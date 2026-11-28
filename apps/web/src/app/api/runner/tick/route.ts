// Called every five minutes by pg_cron (via pg_net) and right after a manual run is queued.
// It answers at once and does the work afterwards, inside the same function, for up to 5 minutes.
// The heavy browser code is loaded only when there is work, so a cold start stays light.
import { after } from 'next/server';
import { adminClient, checkRunnerSecret, runnerConfigured } from '@/server/admin';

export const runtime = 'nodejs';
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!checkRunnerSecret(request.headers.get('authorization'))) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }
  const params = new URL(request.url).searchParams;
  const probe = params.get('probe');
  if (probe) {
    const { probeTarget } = await import('@/server/run-service');
    return Response.json(await probeTarget(probe, params.get('mode') ?? 'page', params.get('variant') ?? 'full'));
  }
  const { data: scheduled, error } = await adminClient().rpc('enqueue_due_schedules');
  if (error) console.error('enqueue failed', error.message);
  // ?wait=1 runs the queue now and reports what happened (for operators; still needs the runner password).
  if (new URL(request.url).searchParams.get('wait') === '1') {
    const { processQueue } = await import('@/server/run-service');
    const report = await processQueue(60_000);
    return Response.json({ scheduled: scheduled ?? 0, enqueueError: error?.message ?? null, ...report });
  }
  after(async () => {
    const { processQueue } = await import('@/server/run-service');
    await processQueue(60_000);
  });
  return Response.json({ accepted: true, scheduled: scheduled ?? 0 }, { status: 202 });
}

/** Health check: is the runner configured, and do its modules load on this server? No secrets are shown. */
export async function GET() {
  const checks: Record<string, string> = {};
  const loaders: Array<[string, () => Promise<unknown>]> = [
    ['runner', () => import('@zebegna/runner')],
    ['playwright', () => import('playwright-core')],
    ['chromium', () => import('@sparticuz/chromium')],
    ['mail', () => import('nodemailer')],
    ['service', () => import('@/server/run-service')],
  ];
  for (const [name, load] of loaders) {
    try {
      await load();
      checks[name] = 'ok';
    } catch (e) {
      checks[name] = e instanceof Error ? e.message.slice(0, 300) : 'failed';
    }
  }
  return Response.json({ configured: runnerConfigured(), checks });
}
