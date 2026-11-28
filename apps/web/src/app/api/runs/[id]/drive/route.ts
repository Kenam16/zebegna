// The run page calls this while a run is queued and keeps the request open while the browser works.
// Runs happen inside a live request (never in the background), which is what Vercel keeps alive.
import { z } from 'zod';
import { supabaseServer } from '@/lib/supabase';
import { runnerConfigured } from '@/server/admin';

export const runtime = 'nodejs';
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success || !runnerConfigured()) return Response.json({ error: 'not found' }, { status: 404 });
  // Row-level security: the run is only visible to members of its organisation.
  const supabase = await supabaseServer();
  const { data: run } = await supabase.from('runs').select('status').eq('id', id).maybeSingle();
  if (!run) return Response.json({ error: 'not found' }, { status: 404 });
  if (run.status !== 'queued') return Response.json({ status: run.status });
  const { processQueue } = await import('@/server/run-service');
  const report = await processQueue(60_000);
  return Response.json({ runs: report.runs.length, errors: report.errors });
}
