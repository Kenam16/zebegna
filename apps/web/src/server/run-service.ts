import 'server-only';
import { randomUUID } from 'node:crypto';
import type { Browser } from 'playwright-core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Journey, secretsUsed } from '@zebegna/journey-schema';
import { decryptSecret, runJourney, startEgressProxy, type RunOutcome, type StepEvent } from '@zebegna/runner';
import { adminClient } from './admin';
import { launchBrowser } from './browser';
import { sendRunAlert } from './mail';

type RunRow = {
  id: string; org_id: string; project_id: string; journey_id: string; environment_id: string; schedule_id: string | null;
  trigger: string; journey_name: string; definition: unknown; base_url: string; started_at: string;
};

const ATTEMPT_TIMEOUT_MS = 100_000;
const STEP_TIMEOUT_MS = 15_000;
const BUCKET = 'run-artifacts';

function siteUrl() {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:3000')).replace(/\/$/, '');
}

async function finish(admin: SupabaseClient, run: RunRow, patch: Record<string, unknown>) {
  // `status = running` guard: a run a user cancelled stays cancelled.
  await admin.from('runs').update({ ...patch, finished_at: new Date().toISOString(), duration_ms: Date.now() - Date.parse(run.started_at) })
    .eq('id', run.id).eq('status', 'running');
}

async function attempt(admin: SupabaseClient, browser: Browser, run: RunRow, journey: Journey, secrets: Record<string, string>, n: number) {
  const proxy = await startEgressProxy();
  const context = await browser.newContext({
    proxy: { server: proxy.url },
    viewport: { width: 1280, height: 800 },
    acceptDownloads: false,
    serviceWorkers: 'block',
    locale: 'en-US',
  });
  const onStep = async (e: StepEvent) => {
    let screenshot_path: string | null = null;
    if (e.screenshot) {
      const path = `${run.org_id}/${run.id}/${String(e.idx).padStart(3, '0')}-try${n}.jpg`;
      const { error } = await admin.storage.from(BUCKET).upload(path, e.screenshot, { contentType: 'image/jpeg', upsert: true });
      if (!error) screenshot_path = path;
    }
    await admin.from('run_steps').upsert({
      run_id: run.id, idx: e.idx, org_id: run.org_id, step_id: e.step.id, kind: e.step.kind, label: e.label,
      status: e.status, duration_ms: e.durationMs ?? null, error: e.error ?? null, url: e.url ?? null, screenshot_path,
    });
  };
  const isCancelled = async () => {
    const { data } = await admin.from('runs').select('status').eq('id', run.id).single();
    return data?.status === 'cancelled';
  };
  try {
    const outcome = await runJourney({ context, baseUrl: run.base_url, journey, secrets, onStep, isCancelled, stepTimeoutMs: STEP_TIMEOUT_MS, totalTimeoutMs: ATTEMPT_TIMEOUT_MS });
    return { outcome, blocked: proxy.blocked.length };
  } finally {
    await context.close().catch(() => {});
    await proxy.close();
  }
}

async function executeRun(admin: SupabaseClient, getBrowser: () => Promise<Browser>, run: RunRow) {
  const parsed = Journey.safeParse(run.definition);
  if (!parsed.success) {
    await finish(admin, run, { status: 'error', error: 'This journey is not valid any more. Open it in the builder and save it again.' });
    return;
  }
  const journey = parsed.data;

  const needed = secretsUsed(journey);
  const secrets: Record<string, string> = {};
  if (needed.length) {
    const key = process.env.ZEBEGNA_SECRET_KEY;
    const { data } = await admin.from('secrets').select('name, ciphertext').eq('project_id', run.project_id).in('name', needed);
    for (const s of data ?? []) {
      try {
        if (key) secrets[s.name] = decryptSecret(s.ciphertext, key, run.project_id, s.name);
      } catch {
        // unreadable secret: the step that needs it reports it as missing
      }
    }
  }

  const browser = await getBrowser();
  const first = await attempt(admin, browser, run, journey, secrets, 1);
  let outcome: RunOutcome = first.outcome;
  let flaky = false;
  let note: string | undefined;
  if (outcome.status === 'failed') {
    // One automatic retry tells a real break from a flaky one.
    const second = await attempt(admin, browser, run, journey, secrets, 2);
    if (second.outcome.status === 'passed') {
      flaky = true;
      note = `Passed on the second try. The first try failed: ${first.outcome.error}`;
    }
    outcome = second.outcome;
  }
  await finish(admin, run, {
    status: outcome.status,
    flaky,
    error: note ?? outcome.error ?? null,
    console_errors: outcome.consoleErrors,
    blocked_requests: first.blocked,
  });
  if (run.schedule_id) await maybeAlert(admin, run, outcome.status === 'passed', note ?? outcome.error);
}

/** Emails only when a scheduled journey changes between working and broken, so alerts never become noise. */
async function maybeAlert(admin: SupabaseClient, run: RunRow, passed: boolean, error?: string) {
  const { data: s } = await admin.from('schedules').select('id, last_status, alert_to, created_by').eq('id', run.schedule_id!).single();
  if (!s) return;
  const now = passed ? 'passed' : 'failed';
  await admin.from('schedules').update({ last_status: now }).eq('id', s.id);
  const changed = s.last_status ? s.last_status !== now : !passed;
  if (!changed || !s.alert_to) return;
  const [{ data: env }, { data: profile }] = await Promise.all([
    admin.from('environments').select('name').eq('id', run.environment_id).single(),
    s.created_by ? admin.from('profiles').select('locale').eq('id', s.created_by).single() : Promise.resolve({ data: null }),
  ]);
  try {
    await sendRunAlert({
      to: s.alert_to, locale: (profile?.locale as 'en' | 'am' | 'om') ?? 'en', journey: run.journey_name,
      environment: env?.name ?? 'production', passed, error, runUrl: `${siteUrl()}/app/runs/${run.id}`,
    });
  } catch (e) {
    console.error('alert email failed', e instanceof Error ? e.message : e);
  }
}

/** Screenshots are kept for 7 days on the free plan. */
async function cleanupOldScreenshots(admin: SupabaseClient) {
  const cutoff = new Date(Date.now() - 7 * 864e5).toISOString();
  const { data } = await admin.from('run_steps').select('screenshot_path, runs!inner(finished_at)')
    .not('screenshot_path', 'is', null).lt('runs.finished_at', cutoff).limit(200);
  const paths = (data ?? []).map((r) => r.screenshot_path as string);
  if (!paths.length) return;
  await admin.storage.from(BUCKET).remove(paths);
  await admin.from('run_steps').update({ screenshot_path: null }).in('screenshot_path', paths);
}

/** Claims and runs queued work until the queue is empty or there isn't time for another run. */
export async function processQueue(budgetMs = 60_000) {
  const admin = adminClient();
  const started = Date.now();
  const worker = randomUUID();
  let browser: Browser | undefined;
  const getBrowser = async () => (browser ??= await launchBrowser());
  await admin.rpc('reap_stuck_runs');
  try {
    while (Date.now() - started < budgetMs) {
      const { data, error } = await admin.rpc('claim_next_run', { p_worker: worker });
      if (error) {
        console.error('claim failed', error.message);
        break;
      }
      const run = (data as RunRow[] | null)?.[0];
      if (!run) break;
      try {
        await executeRun(admin, getBrowser, run);
      } catch (e) {
        console.error('run crashed', run.id, e instanceof Error ? e.message : e);
        await finish(admin, run, { status: 'error', error: 'Zebegna’s runner had a problem with this run. It wasn’t your website’s fault. Try again.' });
      }
    }
  } finally {
    await browser?.close().catch(() => {});
  }
  await cleanupOldScreenshots(admin).catch(() => {});
}

/** Wakes the runner endpoint. Used right after a manual run is queued. */
export async function wakeRunner() {
  const secret = process.env.RUNNER_SECRET;
  if (!secret) return;
  try {
    await fetch(`${siteUrl()}/api/runner/tick`, { method: 'POST', headers: { authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(10_000) });
  } catch (e) {
    console.error('could not wake runner', e instanceof Error ? e.message : e);
  }
}
