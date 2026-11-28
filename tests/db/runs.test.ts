// Security and queue tests for journeys, secrets, runs and schedules.
import { beforeAll, describe, expect, it } from 'vitest';
import { makeDb } from './harness';

const A = '11111111-1111-4111-8111-111111111111'; // owner
const B = '22222222-2222-4222-8222-222222222222'; // outsider, later a viewer
const JOURNEY = { version: 1, name: 'Home', steps: [{ id: 's1', kind: 'goto', path: '/' }, { id: 's2', kind: 'expect-visible', target: { by: 'role', role: 'heading' } }] };

let h: Awaited<ReturnType<typeof makeDb>>;
let orgA = '';
let projectId = '';
let envId = '';
let journeyId = '';

beforeAll(async () => {
  h = await makeDb();
  await h.rows(`insert into auth.users (id, email) values ($1, 'kena@example.com'), ($2, 'bekele@example.com')`, [A, B]);
  orgA = (await h.rows(`select org_id from memberships where user_id = $1`, [A]))[0].org_id;
  projectId = await h.as(A, async () => (await h.rows(`select create_project('Shop', '', 'https://shop.example.com') as id`))[0].id);
  envId = (await h.rows(`select id from environments where project_id = $1`, [projectId]))[0].id;
});

describe('journeys', () => {
  it('lets an editor save a journey, with the organisation taken from the project', async () => {
    const j = await h.as(A, async () => (await h.rows(
      `insert into journeys (project_id, org_id, name, definition, created_by) values ($1, gen_random_uuid(), 'Home', $2, $3) returning id, org_id`,
      [projectId, JOURNEY, A]))[0]);
    journeyId = j.id;
    expect(j.org_id).toBe(orgA);
  });

  it('rejects a definition that is not a version-1 journey', async () => {
    await expect(h.as(A, () => h.rows(`insert into journeys (project_id, org_id, name, definition, created_by) values ($1, $2, 'Bad', '{"steps": 3}', $3)`, [projectId, orgA, A])))
      .rejects.toThrow(/check constraint/);
  });

  it('hides journeys from outsiders', async () => {
    expect(await h.as(B, () => h.rows(`select id from journeys`))).toEqual([]);
  });
});

describe('secrets', () => {
  it('shows members the name but never the encrypted value', async () => {
    await h.as(A, () => h.rows(`insert into secrets (project_id, org_id, name, ciphertext) values ($1, $2, 'SHOP_PASSWORD', 'v1:abc')`, [projectId, orgA]));
    expect(await h.as(A, () => h.rows(`select name from secrets`))).toEqual([{ name: 'SHOP_PASSWORD' }]);
    await expect(h.as(A, () => h.rows(`select ciphertext from secrets`))).rejects.toThrow(/permission denied/);
  });
});

describe('runs', () => {
  let runId = '';
  it('queues a run with a snapshot of the journey', async () => {
    runId = await h.as(A, async () => (await h.rows(`select queue_run($1, $2) as id`, [journeyId, envId]))[0].id);
    const r = (await h.rows(`select status, trigger, base_url, journey_name, definition from runs where id = $1`, [runId]))[0];
    expect(r).toMatchObject({ status: 'queued', trigger: 'manual', base_url: 'https://shop.example.com', journey_name: 'Home' });
    expect(r.definition.steps).toHaveLength(2);
  });

  it('never lets users write results themselves', async () => {
    await expect(h.as(A, () => h.rows(`update runs set status = 'passed' where id = $1`, [runId]))).rejects.toThrow(/permission denied/);
    await expect(h.as(A, () => h.rows(`insert into run_steps (run_id, idx, org_id, step_id, kind, status) values ($1, 0, $2, 's1', 'goto', 'passed')`, [runId, orgA]))).rejects.toThrow(/permission denied/);
  });

  it('refuses outsiders and viewers', async () => {
    await expect(h.as(B, () => h.rows(`select queue_run($1, $2)`, [journeyId, envId]))).rejects.toThrow(/not allowed/);
    await h.rows(`insert into memberships (org_id, user_id, role) values ($1, $2, 'viewer')`, [orgA, B]);
    await expect(h.as(B, () => h.rows(`select queue_run($1, $2)`, [journeyId, envId]))).rejects.toThrow(/not allowed/);
    expect((await h.as(B, () => h.rows(`select id from runs`))).length).toBe(1); // viewers can read results
    expect(await h.as(B, () => h.rows(`select cancel_run($1) as ok`, [runId]))).toEqual([{ ok: false }]);
    await h.rows(`delete from memberships where user_id = $1 and org_id = $2`, [B, orgA]);
  });

  it('allows at most three runs in progress per organisation', async () => {
    await h.as(A, () => h.rows(`select queue_run($1, $2)`, [journeyId, envId]));
    await h.as(A, () => h.rows(`select queue_run($1, $2)`, [journeyId, envId]));
    await expect(h.as(A, () => h.rows(`select queue_run($1, $2)`, [journeyId, envId]))).rejects.toThrow(/too many runs/);
  });

  it('lets only the runner claim work, oldest first, one run per claim', async () => {
    await expect(h.as(A, () => h.rows(`select * from claim_next_run('w1')`))).rejects.toThrow(/permission denied/);
    const claimed = await h.as('service', () => h.rows(`select id, status from claim_next_run('w1')`));
    expect(claimed).toEqual([{ id: runId, status: 'running' }]);
  });

  it('lets an editor cancel a run', async () => {
    expect(await h.as(A, () => h.rows(`select cancel_run($1) as ok`, [runId]))).toEqual([{ ok: true }]);
    expect((await h.rows(`select status from runs where id = $1`, [runId]))[0].status).toBe('cancelled');
    await h.rows(`update runs set status = 'passed' where status in ('queued', 'running')`);
  });
});

describe('schedules', () => {
  it('requires a verified domain before a schedule can be turned on', async () => {
    const insert = () => h.as(A, () => h.rows(
      `insert into schedules (org_id, journey_id, environment_id, every_minutes, created_by) values ($1, $2, $3, 60, $4) returning id`, [orgA, journeyId, envId, A]));
    await expect(insert()).rejects.toThrow(/domain not verified/);
    await h.rows(`insert into domains (org_id, hostname, verified_at) values ($1, 'shop.example.com', now())`, [orgA]);
    expect(await insert()).toHaveLength(1);
  });

  it('rejects intervals shorter than an hour', async () => {
    await expect(h.as(A, () => h.rows(`update schedules set every_minutes = 5`))).rejects.toThrow(/check constraint/);
  });

  it('queues each due schedule once, and moves its next run an hour on', async () => {
    expect(await h.as('service', () => h.rows(`select enqueue_due_schedules() as n`))).toEqual([{ n: 1 }]);
    expect(await h.as('service', () => h.rows(`select enqueue_due_schedules() as n`))).toEqual([{ n: 0 }]);
    const s = (await h.rows(`select next_run_at > now() + interval '59 minutes' as later from schedules`))[0];
    expect(s.later).toBe(true);
    expect((await h.rows(`select trigger from runs where status = 'queued'`))).toEqual([{ trigger: 'schedule' }]);
  });

  it('marks runs the runner abandoned as errors', async () => {
    await h.rows(`update runs set status = 'running', started_at = now() - interval '20 minutes' where status = 'queued'`);
    expect(await h.as('service', () => h.rows(`select reap_stuck_runs() as n`))).toEqual([{ n: 1 }]);
  });
});
