// Row-level security tests. They run the real migration on a real Postgres (PGlite, in-process)
// with a small stand-in for Supabase's auth schema, then act as different users.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

const MIGRATIONS = join(__dirname, '../../supabase/migrations');
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

const AUTH_STUB = `
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
grant usage on schema public to anon;
`;

let db: PGlite;

async function as<T>(user: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role ${user ? 'authenticated' : 'anon'}`);
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [user ?? '']);
  try {
    return await fn();
  } finally {
    await db.exec('reset role');
    await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
  }
}
const rows = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows as any[];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(AUTH_STUB);
  for (const f of readdirSync(MIGRATIONS).filter((n) => n.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join(MIGRATIONS, f), 'utf8'));
  }
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'kena@example.com', '{"display_name":"Kena"}'), ($2, 'bekele@example.com', '{}')`, [A, B]);
});

describe('sign-up', () => {
  it('gives every new user a profile, a free organisation and the owner role', async () => {
    const m = await rows(`select m.role, o.name, o.plan from memberships m join organizations o on o.id = m.org_id where m.user_id = $1`, [A]);
    expect(m).toEqual([{ role: 'owner', name: "Kena's workspace", plan: 'free' }]);
    const p = await rows(`select display_name, locale from profiles where id = $1`, [B]);
    expect(p).toEqual([{ display_name: 'bekele', locale: 'en' }]);
  });
});

describe('projects and environments', () => {
  let projectId = '';
  it('lets an owner create a project with its production environment in one step', async () => {
    projectId = await as(A, async () => (await rows(`select create_project('Demo Shop', 'Coffee shop', 'https://demo.zebegna.app') as id`))[0].id);
    const env = await as(A, () => rows(`select name, base_url from environments where project_id = $1`, [projectId]));
    expect(env).toEqual([{ name: 'production', base_url: 'https://demo.zebegna.app' }]);
  });

  it('hides one organisation’s projects from everyone else', async () => {
    expect(await as(B, () => rows(`select id from projects`))).toEqual([]);
    expect(await as(B, () => rows(`select id from environments`))).toEqual([]);
  });

  it('refuses to create a project inside someone else’s organisation', async () => {
    const orgA = (await rows(`select org_id from memberships where user_id = $1`, [A]))[0].org_id;
    await expect(as(B, () => rows(`insert into projects (org_id, name, created_by) values ($1, 'Sneaky', $2)`, [orgA, B]))).rejects.toThrow(/row-level security/);
  });

  it('silently changes nothing when an outsider tries to rename or delete a project', async () => {
    await as(B, () => rows(`update projects set name = 'Hacked' where id = $1`, [projectId]));
    await as(B, () => rows(`delete from projects where id = $1`, [projectId]));
    expect((await rows(`select name from projects where id = $1`, [projectId]))[0].name).toBe('Demo Shop');
  });

  it('lets a viewer read but not change anything', async () => {
    const orgA = (await rows(`select org_id from memberships where user_id = $1`, [A]))[0].org_id;
    await rows(`insert into memberships (org_id, user_id, role) values ($1, $2, 'viewer')`, [orgA, B]);
    expect(await as(B, () => rows(`select name from projects`))).toEqual([{ name: 'Demo Shop' }]);
    await expect(as(B, () => rows(`insert into environments (project_id, org_id, name, base_url) values ($1, $2, 'staging', 'https://staging.demo.zebegna.app')`, [projectId, orgA]))).rejects.toThrow(/row-level security/);
    await rows(`delete from memberships where user_id = $1 and org_id = $2`, [B, orgA]);
  });

  it('only accepts http and https addresses without credentials', async () => {
    for (const bad of ['ftp://demo.zebegna.app', 'javascript:alert(1)', 'https://user:pass@demo.zebegna.app', 'demo.zebegna.app']) {
      await expect(as(A, () => rows(`insert into environments (project_id, org_id, name, base_url) values ($1, gen_random_uuid(), 'staging', $2)`, [projectId, bad]))).rejects.toThrow(/check constraint/);
    }
  });

  it('fills in the organisation from the project, so it can’t be spoofed', async () => {
    const env = await as(A, async () => (await rows(`insert into environments (project_id, org_id, name, base_url) values ($1, gen_random_uuid(), 'staging', 'https://staging.demo.zebegna.app') returning org_id`, [projectId]))[0]);
    const orgA = (await rows(`select org_id from memberships where user_id = $1`, [A]))[0].org_id;
    expect(env.org_id).toBe(orgA);
  });
});

describe('domains', () => {
  it('lets a user add a hostname but never mark it verified', async () => {
    const orgA = (await rows(`select org_id from memberships where user_id = $1`, [A]))[0].org_id;
    const d = await as(A, async () => (await rows(`insert into domains (org_id, hostname) values ($1, 'demo.zebegna.app') returning token, verified_at`, [orgA]))[0]);
    expect(d.verified_at).toBeNull();
    expect(d.token).toMatch(/^[0-9a-f]{32}$/);
    await expect(as(A, () => rows(`insert into domains (org_id, hostname, verified_at) values ($1, 'shop.example.com', now())`, [orgA]))).rejects.toThrow(/permission denied/);
    await expect(as(A, () => rows(`update domains set verified_at = now()`))).rejects.toThrow(/permission denied/);
  });
});

describe('signed-out visitors', () => {
  it('cannot read any table', async () => {
    await expect(as(null, () => rows(`select * from projects`))).rejects.toThrow(/permission denied/);
  });
});
