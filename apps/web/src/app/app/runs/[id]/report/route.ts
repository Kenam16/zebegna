import { z } from 'zod';
import { Journey } from '@zebegna/journey-schema';
import { toBugReport } from '@zebegna/runner';
import { siteOrigin, supabaseServer } from '@/lib/supabase';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response('Not found', { status: 404 });
  const supabase = await supabaseServer();
  const { data: run } = await supabase
    .from('runs')
    .select('id, status, flaky, journey_name, definition, base_url, error, console_errors, finished_at, environments(name)')
    .eq('id', id)
    .maybeSingle();
  const journey = run ? Journey.safeParse(run.definition) : null;
  if (!run || !journey?.success) return new Response('Not found', { status: 404 });
  const { data: steps } = await supabase.from('run_steps').select('idx, status, error, url, duration_ms').eq('run_id', id).order('idx');
  const md = toBugReport({
    journey: journey.data,
    baseUrl: run.base_url,
    environment: (run.environments as unknown as { name: string } | null)?.name ?? 'production',
    status: run.status,
    error: run.error,
    finishedAt: run.finished_at,
    runUrl: `${await siteOrigin()}/app/runs/${run.id}`,
    steps: steps ?? [],
    consoleErrors: run.console_errors ?? [],
    flaky: run.flaky,
  });
  const file = `zebegna-${run.journey_name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${run.id.slice(0, 8)}.md`;
  return new Response(md, { headers: { 'content-type': 'text/markdown; charset=utf-8', 'content-disposition': `attachment; filename="${file}"` } });
}
