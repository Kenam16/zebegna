-- Zebegna · migration 0002 · journeys, secrets, runs, run steps, schedules
-- Runs are created only through queue_run() (which checks permissions and free-plan limits) and are
-- executed by the runner with the service role. Users can read results but never write them.

alter table public.projects add column is_demo boolean not null default false;

-- ---------- tables ----------
create table public.journeys (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  definition jsonb not null check (jsonb_typeof(definition -> 'steps') = 'array' and definition ->> 'version' = '1'),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, name)
);
create index journeys_project_idx on public.journeys (project_id);

-- Encrypted with AES-256-GCM by the app before it reaches the database. Users can see names, never values.
create table public.secrets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (name ~ '^[A-Z][A-Z0-9_]{0,63}$'),
  ciphertext text not null check (char_length(ciphertext) <= 4000),
  created_at timestamptz not null default now(),
  unique (project_id, name)
);

create table public.schedules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  journey_id uuid not null references public.journeys (id) on delete cascade,
  environment_id uuid not null references public.environments (id) on delete cascade,
  every_minutes int not null check (every_minutes in (60, 180, 360, 720, 1440)),
  enabled boolean not null default true,
  alert_to text check (alert_to is null or (alert_to ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(alert_to) <= 254)),
  next_run_at timestamptz not null default now(),
  last_status text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (journey_id, environment_id)
);

create table public.runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  journey_id uuid not null references public.journeys (id) on delete cascade,
  environment_id uuid not null references public.environments (id) on delete cascade,
  schedule_id uuid references public.schedules (id) on delete set null,
  trigger text not null check (trigger in ('manual', 'schedule')),
  status text not null default 'queued' check (status in ('queued', 'running', 'passed', 'failed', 'timed_out', 'cancelled', 'error')),
  flaky boolean not null default false,
  journey_name text not null,
  definition jsonb not null,          -- snapshot: editing a journey never changes a past run
  base_url text not null,
  error text,
  blocked_requests int not null default 0,
  console_errors text[] not null default '{}',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  duration_ms int,
  claimed_by text
);
create index runs_queue_idx on public.runs (created_at) where status = 'queued';
create index runs_journey_idx on public.runs (journey_id, created_at desc);
create index runs_org_idx on public.runs (org_id, created_at desc);

create table public.run_steps (
  run_id uuid not null references public.runs (id) on delete cascade,
  idx int not null,
  org_id uuid not null references public.organizations (id) on delete cascade,
  step_id text not null,
  kind text not null,
  label text not null default '',
  status text not null check (status in ('running', 'passed', 'failed', 'skipped')),
  duration_ms int,
  error text,
  url text,
  screenshot_path text,
  primary key (run_id, idx)
);

-- ---------- triggers ----------
create function public.set_org_from_project() returns trigger
language plpgsql set search_path = public as $$
begin
  select p.org_id into new.org_id from public.projects p where p.id = new.project_id;
  if new.org_id is null then
    raise exception 'project not found' using errcode = '23503';
  end if;
  return new;
end $$;
create trigger journeys_set_org before insert or update of project_id on public.journeys
  for each row execute function public.set_org_from_project();
create trigger secrets_set_org before insert or update of project_id on public.secrets
  for each row execute function public.set_org_from_project();

create function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
create trigger journeys_touch before update on public.journeys for each row execute function public.touch_updated_at();

-- A schedule needs: the environment in the journey's project, a verified domain, and a free-plan slot.
create function public.schedules_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  j record;
  host text;
  active int;
begin
  select jo.org_id, jo.project_id into j from public.journeys jo where jo.id = new.journey_id;
  if j.org_id is null then raise exception 'journey not found' using errcode = '23503'; end if;
  new.org_id := j.org_id;
  select lower(substring(e.base_url from '^https?://([^/:]+)')) into host
    from public.environments e where e.id = new.environment_id and e.project_id = j.project_id;
  if host is null then raise exception 'environment not in this project' using errcode = '23503'; end if;
  if new.enabled then
    if not exists (select 1 from public.domains d where d.org_id = j.org_id and d.hostname = host and d.verified_at is not null) then
      raise exception 'domain not verified' using errcode = 'ZB003', hint = host;
    end if;
    select count(*) into active from public.schedules s where s.org_id = j.org_id and s.enabled and s.id <> new.id;
    if active >= 3 then raise exception 'free plan allows 3 active schedules' using errcode = 'ZB004'; end if;
  end if;
  if tg_op = 'INSERT' then new.next_run_at := now(); end if;
  return new;
end $$;
create trigger schedules_check before insert or update on public.schedules
  for each row execute function public.schedules_check();

-- ---------- functions users call ----------
create function public.queue_run(p_journey uuid, p_environment uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  j public.journeys;
  e public.environments;
  n int;
  new_run uuid;
begin
  select * into j from public.journeys where id = p_journey;
  if j.id is null or not public.has_role(j.org_id, array['owner', 'editor']) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into e from public.environments where id = p_environment and project_id = j.project_id;
  if e.id is null then raise exception 'environment not found' using errcode = 'P0002'; end if;
  select count(*) into n from public.runs where org_id = j.org_id and status in ('queued', 'running');
  if n >= 3 then raise exception 'too many runs in progress' using errcode = 'ZB001'; end if;
  select count(*) into n from public.runs where org_id = j.org_id and trigger = 'manual' and created_at > now() - interval '1 day';
  if n >= 60 then raise exception 'daily run limit reached' using errcode = 'ZB002'; end if;
  insert into public.runs (org_id, project_id, journey_id, environment_id, trigger, journey_name, definition, base_url, created_by)
    values (j.org_id, j.project_id, j.id, e.id, 'manual', j.name, j.definition, e.base_url, auth.uid())
    returning id into new_run;
  return new_run;
end $$;

create function public.cancel_run(p_run uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare changed int;
begin
  update public.runs set status = 'cancelled', finished_at = now(), error = 'Cancelled by a user'
    where id = p_run and status in ('queued', 'running') and public.has_role(org_id, array['owner', 'editor']);
  get diagnostics changed = row_count;
  return changed > 0;
end $$;

-- ---------- functions only the runner (service role) calls ----------
create function public.claim_next_run(p_worker text) returns setof public.runs
language sql security definer set search_path = public as $$
  update public.runs set status = 'running', started_at = now(), claimed_by = p_worker
  where id = (select id from public.runs where status = 'queued' order by created_at for update skip locked limit 1)
  returning *;
$$;

create function public.enqueue_due_schedules() returns int
language plpgsql security definer set search_path = public as $$
declare
  s record;
  n int := 0;
begin
  for s in
    select sc.id, sc.org_id, sc.journey_id, sc.environment_id, sc.every_minutes, sc.created_by,
           jo.project_id, jo.name, jo.definition, e.base_url
    from public.schedules sc
    join public.journeys jo on jo.id = sc.journey_id
    join public.environments e on e.id = sc.environment_id
    where sc.enabled and sc.next_run_at <= now()
      and exists (select 1 from public.domains d where d.org_id = sc.org_id and d.verified_at is not null
                  and d.hostname = lower(substring(e.base_url from '^https?://([^/:]+)')))
      and not exists (select 1 from public.runs r where r.schedule_id = sc.id and r.status in ('queued', 'running'))
    for update of sc skip locked
  loop
    insert into public.runs (org_id, project_id, journey_id, environment_id, schedule_id, trigger, journey_name, definition, base_url, created_by)
      values (s.org_id, s.project_id, s.journey_id, s.environment_id, s.id, 'schedule', s.name, s.definition, s.base_url, s.created_by);
    update public.schedules set next_run_at = now() + make_interval(mins => s.every_minutes) where id = s.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- A run the runner never finished (the function was killed) is marked as an error, honestly.
create function public.reap_stuck_runs() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.runs set status = 'error', finished_at = now(), error = 'The runner stopped before this run finished.'
    where status = 'running' and started_at < now() - interval '8 minutes';
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------- row-level security ----------
alter table public.journeys enable row level security;
alter table public.secrets enable row level security;
alter table public.schedules enable row level security;
alter table public.runs enable row level security;
alter table public.run_steps enable row level security;

create policy "members read journeys" on public.journeys for select using (public.is_member(org_id));
create policy "editors create journeys" on public.journeys for insert
  with check (public.has_role(org_id, array['owner', 'editor']) and created_by = auth.uid());
create policy "editors change journeys" on public.journeys for update
  using (public.has_role(org_id, array['owner', 'editor'])) with check (public.has_role(org_id, array['owner', 'editor']));
create policy "editors delete journeys" on public.journeys for delete using (public.has_role(org_id, array['owner', 'editor']));

create policy "members see secret names" on public.secrets for select using (public.is_member(org_id));
create policy "editors add secrets" on public.secrets for insert with check (public.has_role(org_id, array['owner', 'editor']));
create policy "editors remove secrets" on public.secrets for delete using (public.has_role(org_id, array['owner', 'editor']));

create policy "members read schedules" on public.schedules for select using (public.is_member(org_id));
create policy "editors create schedules" on public.schedules for insert
  with check (public.has_role(org_id, array['owner', 'editor']) and created_by = auth.uid());
create policy "editors change schedules" on public.schedules for update
  using (public.has_role(org_id, array['owner', 'editor'])) with check (public.has_role(org_id, array['owner', 'editor']));
create policy "editors delete schedules" on public.schedules for delete using (public.has_role(org_id, array['owner', 'editor']));

create policy "members read runs" on public.runs for select using (public.is_member(org_id));
create policy "members read run steps" on public.run_steps for select using (public.is_member(org_id));

-- ---------- privileges ----------
revoke all on public.journeys, public.secrets, public.schedules, public.runs, public.run_steps from anon, authenticated;
grant select on public.journeys, public.schedules, public.runs, public.run_steps to authenticated;
grant insert (project_id, org_id, name, definition, created_by), update (name, definition), delete on public.journeys to authenticated;
grant select (id, project_id, org_id, name, created_at), insert (project_id, org_id, name, ciphertext), delete on public.secrets to authenticated;
grant insert (org_id, journey_id, environment_id, every_minutes, enabled, alert_to, created_by),
      update (every_minutes, enabled, alert_to), delete on public.schedules to authenticated;
grant update (is_demo) on public.projects to authenticated;

revoke execute on function public.queue_run(uuid, uuid), public.cancel_run(uuid) from public, anon;
grant execute on function public.queue_run(uuid, uuid), public.cancel_run(uuid) to authenticated;
revoke execute on function public.claim_next_run(text), public.enqueue_due_schedules(), public.reap_stuck_runs(),
  public.schedules_check(), public.set_org_from_project() from public, anon, authenticated;

-- The runner uses the service role (server-side only, never in the browser).
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant execute on function public.claim_next_run(text), public.enqueue_due_schedules(), public.reap_stuck_runs() to service_role;

-- ---------- storage for screenshots (private; the app hands out short-lived signed links) ----------
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('run-artifacts', 'run-artifacts', false, 2097152, array['image/jpeg', 'image/png'])
      on conflict (id) do nothing;
  end if;
end $$;
