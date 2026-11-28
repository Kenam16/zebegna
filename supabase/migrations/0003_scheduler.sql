-- Zebegna · migration 0003 · the five-minute tick
-- pg_cron calls the app's runner endpoint every five minutes (pg_net does the HTTP call). The endpoint
-- queues due schedules and runs whatever is waiting. The URL and shared secret live in a private table
-- that the Supabase API never exposes; set them once with:
--   insert into zebegna_meta.settings (key, value) values
--     ('tick_url', 'https://YOUR-APP/api/runner/tick'), ('runner_secret', 'SAME VALUE AS RUNNER_SECRET IN VERCEL')
--   on conflict (key) do update set value = excluded.value;

create schema if not exists zebegna_meta;
revoke all on schema zebegna_meta from public;
create table if not exists zebegna_meta.settings (key text primary key, value text not null);
revoke all on zebegna_meta.settings from public;

do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron')
     or not exists (select 1 from pg_available_extensions where name = 'pg_net') then
    raise notice 'pg_cron or pg_net not available here; schedules will not tick.';
    return;
  end if;
  create extension if not exists pg_net;
  create extension if not exists pg_cron;

  create or replace function zebegna_meta.tick() returns void
  language plpgsql security definer set search_path = zebegna_meta, public as $fn$
  declare
    target text;
    secret text;
  begin
    select value into target from zebegna_meta.settings where key = 'tick_url';
    select value into secret from zebegna_meta.settings where key = 'runner_secret';
    if target is null or secret is null then return; end if;
    perform net.http_post(
      url := target,
      headers := jsonb_build_object('Authorization', 'Bearer ' || secret, 'Content-Type', 'application/json'),
      body := '{}'::jsonb,
      timeout_milliseconds := 290000
    );
  end $fn$;
  revoke execute on function zebegna_meta.tick() from public;

  perform cron.schedule('zebegna-tick', '*/5 * * * *', 'select zebegna_meta.tick()');
end $$;
