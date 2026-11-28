// Runs the real migrations on a real Postgres (PGlite, in-process) with a small stand-in for
// Supabase's auth schema and roles, then lets tests act as different users.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const MIGRATIONS = join(__dirname, '../../supabase/migrations');

const AUTH_STUB = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon;
`;

export async function makeDb() {
  const db = new PGlite();
  await db.exec(AUTH_STUB);
  for (const f of readdirSync(MIGRATIONS).filter((n) => n.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join(MIGRATIONS, f), 'utf8'));
  }
  const rows = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows as any[];
  /** Run fn as a signed-in user (uuid), a signed-out visitor (null) or the runner ('service'). */
  async function as<T>(who: string | null, fn: () => Promise<T>): Promise<T> {
    const role = who === 'service' ? 'service_role' : who ? 'authenticated' : 'anon';
    await db.exec(`set role ${role}`);
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [who && who !== 'service' ? who : '']);
    try {
      return await fn();
    } finally {
      await db.exec('reset role');
      await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
    }
  }
  return { db, rows, as };
}
