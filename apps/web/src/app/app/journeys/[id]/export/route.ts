import { z } from 'zod';
import { Journey } from '@zebegna/journey-schema';
import { toPlaywrightTest } from '@zebegna/runner';
import { supabaseServer } from '@/lib/supabase';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response('Not found', { status: 404 });
  const supabase = await supabaseServer();
  const { data: j } = await supabase.from('journeys').select('name, definition, project_id').eq('id', id).maybeSingle();
  const parsed = j ? Journey.safeParse(j.definition) : null;
  if (!j || !parsed?.success) return new Response('Not found', { status: 404 });
  const envId = new URL(req.url).searchParams.get('env');
  let q = supabase.from('environments').select('base_url, name').eq('project_id', j.project_id);
  if (envId && z.uuid().safeParse(envId).success) q = q.eq('id', envId);
  const { data: envs } = await q;
  const env = envs?.find((e) => e.name === 'production') ?? envs?.[0];
  const code = toPlaywrightTest(parsed.data, env?.base_url ?? 'https://example.com');
  const file = `${j.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'journey'}.spec.ts`;
  return new Response(code, { headers: { 'content-type': 'text/plain; charset=utf-8', 'content-disposition': `attachment; filename="${file}"` } });
}
