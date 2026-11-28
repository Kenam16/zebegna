// Called every five minutes by pg_cron (via pg_net) and right after a manual run is queued.
// It answers at once and does the work afterwards, inside the same function, for up to 5 minutes.
import { after } from 'next/server';
import { adminClient, checkRunnerSecret } from '@/server/admin';
import { processQueue } from '@/server/run-service';

export const runtime = 'nodejs';
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!checkRunnerSecret(request.headers.get('authorization'))) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }
  const { data: scheduled, error } = await adminClient().rpc('enqueue_due_schedules');
  if (error) console.error('enqueue failed', error.message);
  after(() => processQueue(60_000));
  return Response.json({ accepted: true, scheduled: scheduled ?? 0 }, { status: 202 });
}
