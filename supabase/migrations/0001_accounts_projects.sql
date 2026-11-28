-- Zebegna · migration 0001 · accounts, organisations, projects, environments, domains
-- Every row belongs to an organisation. Row-level security decides who can see or change it,
-- so a bug in the app can never leak one customer's data to another.

-- ---------- tables ----------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  locale text not null default 'en' check (locale in ('en', 'am', 'om')),
  created_at timestamptz not null default now()
);

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  plan text not null default 'free' check (plan in ('free')),
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.memberships (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'editor', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index memberships_user_idx on public.memberships (user_id);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text not null default '' check (char_length(description) <= 500),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (org_id, name)
);
create index projects_org_idx on public.projects (org_id);

create table public.domains (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  hostname text not null check (hostname ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
  method text not null default 'dns' check (method in ('dns', 'meta')),
  token text not null default replace(gen_random_uuid()::text, '-', ''),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (org_id, hostname)
);

create table public.environments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (name in ('development', 'staging', 'production')),
  base_url text not null check (base_url ~ '^https?://[^/@\s]+(/.*)?$' and char_length(base_url) <= 500),
  domain_id uuid references public.domains (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (project_id, name)
);
create index environments_project_idx on public.environments (project_id);

-- ---------- helpers (security definer so policies don't recurse into memberships) ----------
create function public.is_member(target_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.memberships m where m.org_id = target_org and m.user_id = auth.uid());
$$;

create function public.has_role(target_org uuid, roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.memberships m where m.org_id = target_org and m.user_id = auth.uid() and m.role = any (roles));
$$;

-- environments copy org_id from their project, so policies can check one column
create function public.environments_set_org() returns trigger
language plpgsql set search_path = public as $$
begin
  select p.org_id into new.org_id from public.projects p where p.id = new.project_id;
  if new.org_id is null then
    raise exception 'project not found' using errcode = '23503';
  end if;
  return new;
end $$;
create trigger environments_set_org before insert or update of project_id on public.environments
  for each row execute function public.environments_set_org();

-- every new user gets a profile, a free organisation and the owner role in it
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  new_org uuid;
  shown text := coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), split_part(new.email, '@', 1), 'My');
begin
  insert into public.profiles (id, display_name, locale)
    values (new.id, shown, coalesce(nullif(new.raw_user_meta_data ->> 'locale', ''), 'en'));
  insert into public.organizations (name) values (left(shown || '''s workspace', 80)) returning id into new_org;
  insert into public.memberships (org_id, user_id, role) values (new_org, new.id, 'owner');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- create a project and its production environment in one transaction, as the calling user
create function public.create_project(p_name text, p_description text, p_base_url text) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  target_org uuid;
  new_project uuid;
begin
  select m.org_id into target_org from public.memberships m
    where m.user_id = auth.uid() and m.role in ('owner', 'editor')
    order by m.created_at limit 1;
  if target_org is null then
    raise exception 'no organisation you can edit' using errcode = '42501';
  end if;
  insert into public.projects (org_id, name, description, created_by)
    values (target_org, p_name, coalesce(p_description, ''), auth.uid()) returning id into new_project;
  insert into public.environments (project_id, org_id, name, base_url)
    values (new_project, target_org, 'production', p_base_url);
  return new_project;
end $$;

-- ---------- row-level security ----------
alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.projects enable row level security;
alter table public.domains enable row level security;
alter table public.environments enable row level security;

create policy "own profile: read" on public.profiles for select using (id = auth.uid());
create policy "own profile: update" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

create policy "members read their organisation" on public.organizations for select using (public.is_member(id));
create policy "owners rename their organisation" on public.organizations for update
  using (public.has_role(id, array['owner'])) with check (public.has_role(id, array['owner']));

create policy "members see who else is in the organisation" on public.memberships for select using (public.is_member(org_id));
create policy "owners manage memberships" on public.memberships for all
  using (public.has_role(org_id, array['owner'])) with check (public.has_role(org_id, array['owner']));

create policy "members read projects" on public.projects for select using (public.is_member(org_id));
create policy "editors create projects" on public.projects for insert
  with check (public.has_role(org_id, array['owner', 'editor']) and created_by = auth.uid());
create policy "editors change projects" on public.projects for update
  using (public.has_role(org_id, array['owner', 'editor'])) with check (public.has_role(org_id, array['owner', 'editor']));
create policy "editors delete projects" on public.projects for delete using (public.has_role(org_id, array['owner', 'editor']));

create policy "members read environments" on public.environments for select using (public.is_member(org_id));
create policy "editors create environments" on public.environments for insert with check (public.has_role(org_id, array['owner', 'editor']));
create policy "editors change environments" on public.environments for update
  using (public.has_role(org_id, array['owner', 'editor'])) with check (public.has_role(org_id, array['owner', 'editor']));
create policy "editors delete environments" on public.environments for delete using (public.has_role(org_id, array['owner', 'editor']));

create policy "members read domains" on public.domains for select using (public.is_member(org_id));
create policy "editors add domains" on public.domains for insert with check (public.has_role(org_id, array['owner', 'editor']));
create policy "editors remove domains" on public.domains for delete using (public.has_role(org_id, array['owner', 'editor']));

-- ---------- privileges ----------
-- Supabase grants everything to anon and authenticated by default; take it all back first,
-- then grant only what the app needs. The policies above then decide which rows.
-- Domains: users may add a hostname but can never set token or verified_at themselves.
revoke all on public.profiles, public.organizations, public.memberships, public.projects, public.environments, public.domains from anon, authenticated;
grant usage on schema public to authenticated;
grant select on public.profiles, public.organizations, public.memberships, public.projects, public.environments, public.domains to authenticated;
grant update (display_name, locale) on public.profiles to authenticated;
grant update (name) on public.organizations to authenticated;
grant insert, update, delete on public.memberships to authenticated;
grant insert, update, delete on public.projects to authenticated;
grant insert, update, delete on public.environments to authenticated;
grant insert (org_id, hostname, method), delete on public.domains to authenticated;
grant execute on function public.create_project(text, text, text) to authenticated;
revoke execute on function public.create_project(text, text, text) from anon, public;
revoke execute on function public.handle_new_user() from anon, authenticated, public;
