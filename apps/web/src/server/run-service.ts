import 'server-only';
import { randomUUID } from 'node:crypto';
import type { Browser } from 'playwright-core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Journey, secretsUsed } from '@zebegna/journey-schema';
import { decryptSecret, runJourney, startEgressProxy, type RunOutcome, type StepEvent } from '@zebegna/runner';
import { adminClient } from './admin';
import { sendRunAlert } from './mail';
import { siteUrl } from './wake';

type RunRow = {
  id: string; org_id: string; project_id: string; journey_id: string; environment_id: string; schedule_id: string | null;
  trigger: string; journey_name: string; definition: unknown; base_url: string; started_at: string;
};

export function runContextOptions(proxyUrl: string, variant = process.env.ZEBEGNA_CONTEXT_VARIANT ?? 'full') {
  const base = { proxy: { server: proxyUrl } };
  if (variant === 'bare') return base;
  return { ...base, viewport: { width: 1280, height: 800 }, acceptDownloads: false, serviceWorkers: 'block' as const, locale: 'en-US' };
}

const ATTEMPT_TIMEOUT_MS = 100_000;
const STEP_TIMEOUT_MS = 15_000;
const BUCKET = 'run-artifacts';


async function finish(admin: SupabaseClient, run: RunRow, patch: Record<string, unknown>) {
  // `status = running` guard: a run a user cancelled stays cancelled.
  await admin.from('runs').update({ ...patch, finished_at: new Date().toISOString(), duration_ms: Date.now() - Date.parse(run.started_at) })
    .eq('id', run.id).eq('status', 'running');
}

async function attempt(admin: SupabaseClient, browser: Browser, run: RunRow, journey: Journey, secrets: Record<string, string>, n: number) {
  const proxy = await startEgressProxy();
  const context = await browser.newContext(runContextOptions(proxy.url));
  const save = async (e: StepEvent) => {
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
  // Saving happens alongside the browser instead of blocking it; writes stay in order and finish before the result.
  let saving = Promise.resolve();
  const onStep = (e: StepEvent) => {
    saving = saving.then(() => save(e)).catch((err) => console.error('saving a step failed', err instanceof Error ? err.message : err));
  };
  const isCancelled = async () => {
    const { data } = await admin.from('runs').select('status').eq('id', run.id).single();
    return data?.status === 'cancelled';
  };
  try {
    const outcome = await runJourney({ context, baseUrl: run.base_url, journey, secrets, onStep, isCancelled, stepTimeoutMs: STEP_TIMEOUT_MS, totalTimeoutMs: ATTEMPT_TIMEOUT_MS, blockedLog: proxy.blocked });
    await saving;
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

  const first = await attempt(admin, await getBrowser(), run, journey, secrets, 1);
  let outcome: RunOutcome = first.outcome;
  let flaky = false;
  let note: string | undefined;
  if (outcome.status === 'failed') {
    // One automatic retry tells a real break from a flaky one.
    const second = await attempt(admin, await getBrowser(), run, journey, secrets, 2);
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
export type QueueReport = { runs: Array<{ id: string; ok: boolean; error?: string }>; errors: string[] };

export async function processQueue(budgetMs = 60_000): Promise<QueueReport> {
  const report: QueueReport = { runs: [], errors: [] };
  const admin = adminClient();
  const started = Date.now();
  const worker = randomUUID();
  let browser: Browser | undefined;
  // A crashed browser is replaced, so one bad page can't break the retry or the next run.
  const getBrowser = async () => {
    if (!browser?.isConnected()) {
      await browser?.close().catch(() => {});
      browser = await (await import('./browser')).launchBrowser();
    }
    return browser;
  };
  await admin.rpc('reap_stuck_runs');
  try {
    while (Date.now() - started < budgetMs) {
      const { data, error } = await admin.rpc('claim_next_run', { p_worker: worker });
      if (error) {
        console.error('claim failed', error.message);
        report.errors.push(`claim: ${error.message}`);
        break;
      }
      const run = (data as RunRow[] | null)?.[0];
      if (!run) break;
      try {
        await executeRun(admin, getBrowser, run);
        report.runs.push({ id: run.id, ok: true });
      } catch (e) {
        const msg = e instanceof Error ? e.message.slice(0, 500) : String(e);
        console.error('run crashed', run.id, msg);
        report.runs.push({ id: run.id, ok: false, error: msg });
        await finish(admin, run, { status: 'error', error: `Zebegna’s runner had a problem with this run (not your website’s fault): ${msg}` });
      }
    }
  } finally {
    await browser?.close().catch(() => {});
  }
  await cleanupOldScreenshots(admin).catch(() => {});
  return report;
}

/** Operator diagnostics: load one URL through the real proxy and report DNS, the proxy's verdict and the browser's result. */
export async function probeTarget(url: string, mode = 'page', variant = 'full') {
  const { lookup } = await import('node:dns/promises');
  const out: Record<string, unknown> = { url };
  try {
    out.dns = (await lookup(new URL(url).hostname, { all: true, verbatim: true })).map((a) => a.address);
  } catch (e) {
    out.dns = `failed: ${e instanceof Error ? e.message : e}`;
  }
  const proxy = await startEgressProxy();
  out.proxy = proxy.url;
  let browser: Browser | undefined;
  try {
    browser = await (await import('./browser')).launchBrowser();
    out.browser = browser.version();
    if (mode === 'retry') {
      // Two full attempts of the planted-bug journey with cleanup in between, timing every stage.
      const { DEMO_JOURNEYS } = await import('@/lib/demo');
      const t0 = Date.now();
      const log: string[] = [];
      const mark = (m: string) => log.push(`${((Date.now() - t0) / 1000).toFixed(1)}s ${m}`);
      out.log = log;
      for (const n of [1, 2]) {
        const px = await startEgressProxy();
        mark(`attempt ${n}: proxy up`);
        const ctx = await browser.newContext(runContextOptions(px.url, variant));
        mark('context up');
        const o = await runJourney({ context: ctx, baseUrl: url, journey: DEMO_JOURNEYS[2], onStep: () => {}, stepTimeoutMs: 5000 });
        mark(`run ${o.status}`);
        await Promise.race([ctx.close(), new Promise((r) => setTimeout(r, 15000))]);
        mark('context closed (or 15 s passed)');
        await Promise.race([px.close(), new Promise((r) => setTimeout(r, 15000))]);
        mark('proxy closed (or 15 s passed)');
      }
      out.browserConnected = browser.isConnected();
      return out;
    }
    const context = await browser.newContext(runContextOptions(proxy.url, variant));
    if (mode === 'journey') {
      const { DEMO_JOURNEYS, DEMO_PASSWORD } = await import('@/lib/demo');
      const events: unknown[] = [];
      const outcome = await runJourney({
        context, baseUrl: url, journey: DEMO_JOURNEYS[0], secrets: { DEMO_PASSWORD },
        onStep: (e) => void events.push({ idx: e.idx, status: e.status, ms: e.durationMs, error: e.error, url: e.url, shot: e.screenshot?.length }),
        stepTimeoutMs: STEP_TIMEOUT_MS, totalTimeoutMs: ATTEMPT_TIMEOUT_MS,
      });
      out.outcome = outcome;
      out.events = events.filter((e) => (e as { status: string }).status !== 'running');
    } else {
      const page = await context.newPage();
      const res = await page.goto(url, { timeout: 15_000 });
      out.status = res?.status();
      out.title = await page.title();
    }
    out.browserConnected = browser.isConnected();
  } catch (e) {
    out.error = e instanceof Error ? e.message.slice(0, 600) : String(e);
  } finally {
    out.blocked = proxy.blocked;
    await browser?.close().catch(() => {});
    await proxy.close();
  }
  return out;
}
