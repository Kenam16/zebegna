'use server';
// Journeys, runs, secrets, domains, schedules and the demo shop. Same rules as actions.ts:
// validate first, then let row-level security decide. The service role is used only where a user
// can't be trusted to write the value (verified_at) or for the demo shop's own domain.
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { Journey } from '@zebegna/journey-schema';
import { encryptSecret } from '@zebegna/runner';
import { DEMO_JOURNEYS, DEMO_PASSWORD } from '@/lib/demo';
import { errorKey, siteOrigin, supabaseServer } from '@/lib/supabase';
import { adminClient, runnerConfigured } from '@/server/admin';
import { wakeRunner } from '@/server/wake';
import { verifyOwnership } from '@/server/verify-domain';

const field = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const uuid = (v: string) => (z.uuid().safeParse(v).success ? v : null);

function codeKey(error: { code?: string } | null, fallback = 'generic'): string {
  switch (error?.code) {
    case 'ZB001': return 'busy';
    case 'ZB002': return 'daily_limit';
    case 'ZB003': return 'domain_not_verified';
    case 'ZB004': return 'schedule_limit';
    default: return errorKey(error, fallback);
  }
}

// ---------- journeys ----------
export async function saveJourney(fd: FormData) {
  const projectId = uuid(field(fd, 'project_id'));
  if (!projectId) redirect('/app');
  const journeyId = uuid(field(fd, 'journey_id'));
  const back = journeyId ? `/app/journeys/${journeyId}` : `/app/projects/${projectId}/journeys/new`;
  let raw: unknown;
  try {
    raw = JSON.parse(field(fd, 'definition'));
  } catch {
    redirect(`${back}?m=invalid_journey`);
  }
  const parsed = Journey.safeParse({ ...(raw as object), version: 1, name: field(fd, 'name') });
  if (!parsed.success) redirect(`${back}?m=invalid_journey`);
  const supabase = await supabaseServer();
  const { data: auth } = await supabase.auth.getUser();
  if (journeyId) {
    const { data, error } = await supabase.from('journeys').update({ name: parsed.data.name, definition: parsed.data }).eq('id', journeyId).select('id');
    if (error || !data?.length) redirect(`${back}?m=${error ? codeKey(error, 'journey_name_taken') : 'not_allowed'}`);
    redirect(`/app/journeys/${journeyId}?m=journey_saved`);
  }
  const { data, error } = await supabase.from('journeys')
    .insert({ project_id: projectId, org_id: projectId, name: parsed.data.name, definition: parsed.data, created_by: auth.user?.id })
    .select('id').single();
  if (error || !data) redirect(`${back}?m=${codeKey(error, 'journey_name_taken')}`);
  redirect(`/app/journeys/${data.id}?m=journey_saved`);
}

export async function deleteJourney(fd: FormData) {
  const id = uuid(field(fd, 'journey_id'));
  const projectId = uuid(field(fd, 'project_id'));
  if (!id || !projectId) redirect('/app');
  const supabase = await supabaseServer();
  const { data } = await supabase.from('journeys').delete().eq('id', id).select('id');
  redirect(data?.length ? `/app/projects/${projectId}?m=journey_deleted` : `/app/journeys/${id}?m=not_allowed`);
}

// ---------- runs ----------
export async function runNow(fd: FormData) {
  const journeyId = uuid(field(fd, 'journey_id'));
  const envId = uuid(field(fd, 'environment_id'));
  if (!journeyId || !envId) redirect('/app');
  if (!runnerConfigured()) redirect(`/app/journeys/${journeyId}?m=runner_off`);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc('queue_run', { p_journey: journeyId, p_environment: envId });
  if (error || !data) redirect(`/app/journeys/${journeyId}?m=${codeKey(error)}`);
  // Wait for the runner to accept (it answers in well under a second), so a run never sits unnoticed.
  await wakeRunner();
  redirect(`/app/runs/${data as string}`);
}

export async function cancelRun(fd: FormData) {
  const id = uuid(field(fd, 'run_id'));
  if (!id) redirect('/app');
  const supabase = await supabaseServer();
  const { data } = await supabase.rpc('cancel_run', { p_run: id });
  redirect(`/app/runs/${id}?m=${data ? 'run_cancelled' : 'not_allowed'}`);
}

// ---------- secrets ----------
export async function addSecret(fd: FormData) {
  const projectId = uuid(field(fd, 'project_id'));
  if (!projectId) redirect('/app');
  const back = `/app/projects/${projectId}#secrets`;
  const name = field(fd, 'name').toUpperCase();
  const value = String(fd.get('value') ?? '');
  if (!/^[A-Z][A-Z0-9_]{0,63}$/.test(name) || !value || value.length > 1000) redirect(back.replace('#', '?m=secret_invalid#'));
  const key = process.env.ZEBEGNA_SECRET_KEY;
  if (!key) redirect(back.replace('#', '?m=runner_off#'));
  const supabase = await supabaseServer();
  const { error } = await supabase.from('secrets').insert({ project_id: projectId, org_id: projectId, name, ciphertext: encryptSecret(value, key, projectId, name) });
  redirect(back.replace('#', `?m=${error ? codeKey(error, 'secret_exists') : 'secret_added'}#`));
}

export async function deleteSecret(fd: FormData) {
  const projectId = uuid(field(fd, 'project_id'));
  const id = uuid(field(fd, 'secret_id'));
  if (!projectId || !id) redirect('/app');
  const supabase = await supabaseServer();
  const { data } = await supabase.from('secrets').delete().eq('id', id).select('id');
  redirect(`/app/projects/${projectId}?m=${data?.length ? 'secret_deleted' : 'not_allowed'}#secrets`);
}

// ---------- domains ----------
export async function startDomain(fd: FormData) {
  const projectId = uuid(field(fd, 'project_id'));
  const hostname = field(fd, 'hostname').toLowerCase();
  if (!projectId) redirect('/app');
  const supabase = await supabaseServer();
  const { data: project } = await supabase.from('projects').select('org_id').eq('id', projectId).maybeSingle();
  if (!project) redirect('/app');
  const { error } = await supabase.from('domains').insert({ org_id: project.org_id, hostname, method: 'dns' });
  if (error && error.code !== '23505') redirect(`/app/projects/${projectId}?m=${codeKey(error)}#domains`);
  // Zebegna's own demo shop is ours, so it is verified at once.
  if (hostname === new URL(await siteOrigin()).hostname && runnerConfigured()) {
    await adminClient().from('domains').update({ verified_at: new Date().toISOString() }).eq('org_id', project.org_id).eq('hostname', hostname);
    redirect(`/app/projects/${projectId}?m=domain_verified#domains`);
  }
  redirect(`/app/projects/${projectId}?m=domain_added#domains`);
}

export async function checkDomain(fd: FormData) {
  const projectId = uuid(field(fd, 'project_id'));
  const domainId = uuid(field(fd, 'domain_id'));
  if (!projectId || !domainId) redirect('/app');
  const supabase = await supabaseServer();
  // Reading through the user's client proves they belong to this organisation.
  const { data: d } = await supabase.from('domains').select('id, hostname, token, verified_at').eq('id', domainId).maybeSingle();
  if (!d) redirect(`/app/projects/${projectId}?m=not_allowed#domains`);
  if (!d.verified_at) {
    if (!runnerConfigured() || !(await verifyOwnership(d.hostname, d.token))) redirect(`/app/projects/${projectId}?m=verify_failed#domains`);
    await adminClient().from('domains').update({ verified_at: new Date().toISOString() }).eq('id', d.id);
  }
  redirect(`/app/projects/${projectId}?m=domain_verified#domains`);
}

// ---------- schedules ----------
const Interval = z.coerce.number().pipe(z.union([z.literal(60), z.literal(180), z.literal(360), z.literal(720), z.literal(1440)]));

export async function addSchedule(fd: FormData) {
  const journeyId = uuid(field(fd, 'journey_id'));
  const envId = uuid(field(fd, 'environment_id'));
  if (!journeyId || !envId) redirect('/app');
  const back = `/app/journeys/${journeyId}`;
  const every = Interval.safeParse(field(fd, 'every_minutes'));
  const alertRaw = field(fd, 'alert_to');
  const alert = alertRaw ? z.email().safeParse(alertRaw) : null;
  if (!every.success || (alert && !alert.success)) redirect(`${back}?m=generic#schedules`);
  const supabase = await supabaseServer();
  const { data: auth } = await supabase.auth.getUser();
  const { error } = await supabase.from('schedules').insert({
    org_id: journeyId, journey_id: journeyId, environment_id: envId, every_minutes: every.data,
    alert_to: alert?.data ?? null, created_by: auth.user?.id,
  });
  redirect(`${back}?m=${error ? codeKey(error, 'schedule_exists') : 'schedule_added'}#schedules`);
}

export async function toggleSchedule(fd: FormData) {
  const journeyId = uuid(field(fd, 'journey_id'));
  const id = uuid(field(fd, 'schedule_id'));
  if (!journeyId || !id) redirect('/app');
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from('schedules').update({ enabled: field(fd, 'enabled') === 'true' }).eq('id', id).select('id');
  redirect(`/app/journeys/${journeyId}?m=${error ? codeKey(error) : data?.length ? 'schedule_updated' : 'not_allowed'}#schedules`);
}

export async function deleteSchedule(fd: FormData) {
  const journeyId = uuid(field(fd, 'journey_id'));
  const id = uuid(field(fd, 'schedule_id'));
  if (!journeyId || !id) redirect('/app');
  const supabase = await supabaseServer();
  const { data } = await supabase.from('schedules').delete().eq('id', id).select('id');
  redirect(`/app/journeys/${journeyId}?m=${data?.length ? 'schedule_deleted' : 'not_allowed'}#schedules`);
}

// ---------- demo shop ----------
export async function createDemo() {
  const supabase = await supabaseServer();
  const { data: existing } = await supabase.from('projects').select('id').eq('is_demo', true).limit(1).maybeSingle();
  if (existing) redirect(`/app/projects/${existing.id}`);
  const origin = await siteOrigin();
  const { data: projectId, error } = await supabase.rpc('create_project', {
    p_name: 'Demo coffee shop',
    p_description: 'Demo data: a practice shop that ships with Zebegna. One journey has a planted bug on purpose.',
    p_base_url: `${origin}/demo/shop`,
  });
  if (error || !projectId) redirect(`/app?m=${codeKey(error, 'name_taken')}`);
  const id = projectId as string;
  await supabase.from('projects').update({ is_demo: true }).eq('id', id);
  const { data: auth } = await supabase.auth.getUser();
  await supabase.from('journeys').insert(DEMO_JOURNEYS.map((j) => ({ project_id: id, org_id: id, name: j.name, definition: j, created_by: auth.user?.id })));
  const key = process.env.ZEBEGNA_SECRET_KEY;
  if (key) await supabase.from('secrets').insert({ project_id: id, org_id: id, name: 'DEMO_PASSWORD', ciphertext: encryptSecret(DEMO_PASSWORD, key, id, 'DEMO_PASSWORD') });
  const { data: project } = await supabase.from('projects').select('org_id').eq('id', id).single();
  if (project && runnerConfigured()) {
    const hostname = new URL(origin).hostname;
    await supabase.from('domains').insert({ org_id: project.org_id, hostname });
    await adminClient().from('domains').update({ verified_at: new Date().toISOString() }).eq('org_id', project.org_id).eq('hostname', hostname);
  }
  redirect(`/app/projects/${id}?m=demo_ready`);
}
