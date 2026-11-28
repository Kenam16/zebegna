'use server';
// Every change a user makes goes through here. Input is validated with zod and net-guard first;
// the database's row-level security then decides whether this user may make the change at all.
import { checkTargetUrl } from '@zebegna/net-guard';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { LOCALE_COOKIE, getLocale, isLocale } from '@/lib/i18n';
import { errorKey, siteOrigin, supabaseServer } from '@/lib/supabase';

const field = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const Uuid = z.uuid();
const Credentials = z.object({ email: z.email().max(254), password: z.string().min(8).max(72) });

function authErrorKey(e: { code?: string; status?: number }): string {
  if (e.code === 'invalid_credentials') return 'invalid_credentials';
  if (e.code === 'email_not_confirmed') return 'email_not_confirmed';
  if (e.code === 'weak_password') return 'weak_password';
  if (e.code === 'email_address_invalid') return 'invalid_email';
  if (e.status === 429 || e.code?.includes('rate_limit')) return 'rate_limited';
  return 'generic';
}

/** A base URL is stored as origin + path only: no query string, no fragment. */
function baseUrlOrError(raw: string): { url: string } | { error: string } {
  const v = checkTargetUrl(raw);
  if (!v.ok) return { error: `url.${v.reason}` };
  const path = v.url.pathname === '/' ? '' : v.url.pathname.replace(/\/$/, '');
  return { url: v.url.origin + path };
}

// ---------- account ----------
export async function signIn(fd: FormData) {
  const parsed = Credentials.safeParse({ email: field(fd, 'email'), password: String(fd.get('password') ?? '') });
  if (!parsed.success) redirect('/login?m=invalid_credentials');
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) redirect(`/login?m=${authErrorKey(error)}`);
  const { data: profile } = await supabase.from('profiles').select('locale').eq('id', data.user.id).maybeSingle();
  if (isLocale(profile?.locale)) (await cookies()).set(LOCALE_COOKIE, profile.locale, { path: '/', maxAge: 31536000, sameSite: 'lax' });
  redirect('/app');
}

export async function signUp(fd: FormData) {
  const parsed = Credentials.safeParse({ email: field(fd, 'email'), password: String(fd.get('password') ?? '') });
  if (!parsed.success) {
    redirect(`/login?mode=signup&m=${z.email().safeParse(field(fd, 'email')).success ? 'weak_password' : 'invalid_email'}`);
  }
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.signUp({
    ...parsed.data,
    options: {
      emailRedirectTo: `${await siteOrigin()}/auth/callback`,
      data: { display_name: field(fd, 'display_name').slice(0, 60), locale: await getLocale() },
    },
  });
  if (error) redirect(`/login?mode=signup&m=${authErrorKey(error)}`);
  // With email confirmation on (the Supabase default) there is no session yet. The same notice is
  // shown whether or not the address already had an account, so nobody can probe for accounts.
  redirect(data.session ? '/app' : '/login?m=check_email');
}

export async function signOut() {
  const supabase = await supabaseServer();
  await supabase.auth.signOut();
  redirect('/login');
}

export async function setLocale(fd: FormData) {
  const locale = field(fd, 'locale');
  if (!isLocale(locale)) return;
  (await cookies()).set(LOCALE_COOKIE, locale, { path: '/', maxAge: 31536000, sameSite: 'lax' });
  try {
    const supabase = await supabaseServer();
    const { data } = await supabase.auth.getUser();
    if (data.user) await supabase.from('profiles').update({ locale }).eq('id', data.user.id);
  } catch {
    // Signed out or Supabase not configured: the cookie alone is enough.
  }
  revalidatePath('/', 'layout');
}

// ---------- projects ----------
const ProjectInput = z.object({ name: z.string().min(1).max(80), description: z.string().max(500) });

export async function createProject(fd: FormData) {
  const input = ProjectInput.safeParse({ name: field(fd, 'name'), description: field(fd, 'description') });
  if (!input.success) redirect('/app?m=name_required');
  const base = baseUrlOrError(field(fd, 'base_url'));
  if ('error' in base) redirect(`/app?m=${base.error}`);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc('create_project', {
    p_name: input.data.name,
    p_description: input.data.description,
    p_base_url: base.url,
  });
  if (error) {
    console.error('create_project failed', error.code);
    redirect(`/app?m=${errorKey(error, 'name_taken')}`);
  }
  redirect(`/app/projects/${data as string}?m=created`);
}

export async function deleteProject(fd: FormData) {
  const id = Uuid.safeParse(field(fd, 'project_id'));
  if (!id.success) redirect('/app');
  const supabase = await supabaseServer();
  const { data: project } = await supabase.from('projects').select('name').eq('id', id.data).maybeSingle();
  if (!project) redirect('/app');
  if (field(fd, 'confirm_name') !== project.name) redirect(`/app/projects/${id.data}?m=confirm_mismatch`);
  const { data: gone, error } = await supabase.from('projects').delete().eq('id', id.data).select('id');
  if (error || !gone?.length) redirect(`/app/projects/${id.data}?m=${error ? errorKey(error, 'generic') : 'not_allowed'}`);
  redirect('/app?m=project_deleted');
}

// ---------- environments ----------
const EnvName = z.enum(['development', 'staging', 'production']);

export async function addEnvironment(fd: FormData) {
  const id = Uuid.safeParse(field(fd, 'project_id'));
  if (!id.success) redirect('/app');
  const back = `/app/projects/${id.data}`;
  const name = EnvName.safeParse(field(fd, 'name'));
  if (!name.success) redirect(`${back}?m=generic`);
  const base = baseUrlOrError(field(fd, 'base_url'));
  if ('error' in base) redirect(`${back}?m=${base.error}`);
  const supabase = await supabaseServer();
  // org_id is overwritten by a database trigger from the project, so it can't be spoofed.
  const { data: project } = await supabase.from('projects').select('org_id').eq('id', id.data).maybeSingle();
  if (!project) redirect('/app');
  const { error } = await supabase.from('environments').insert({ project_id: id.data, org_id: project.org_id, name: name.data, base_url: base.url });
  if (error) redirect(`${back}?m=${errorKey(error, 'env_exists')}`);
  redirect(`${back}?m=env_added`);
}

export async function deleteEnvironment(fd: FormData) {
  const project = Uuid.safeParse(field(fd, 'project_id'));
  const env = Uuid.safeParse(field(fd, 'environment_id'));
  if (!project.success || !env.success) redirect('/app');
  const back = `/app/projects/${project.data}`;
  const supabase = await supabaseServer();
  const { data: gone, error } = await supabase.from('environments').delete().eq('id', env.data).eq('project_id', project.data).select('id');
  if (error || !gone?.length) redirect(`${back}?m=${error ? errorKey(error, 'generic') : 'not_allowed'}`);
  redirect(`${back}?m=env_deleted`);
}
