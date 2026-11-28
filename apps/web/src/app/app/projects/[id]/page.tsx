import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { addEnvironment, deleteEnvironment, deleteProject } from '@/app/actions';
import { ENV_ORDER, EnvLine, Message, type EnvName } from '@/components/ui';
import { getT } from '@/lib/i18n';
import { supabaseServer } from '@/lib/supabase';

export const metadata: Metadata = { title: 'Project' };

type Env = { id: string; name: EnvName; base_url: string };

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { locale, t } = await getT();
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const { data: project } = await supabase
    .from('projects')
    .select('id, name, description, environments(id, name, base_url)')
    .eq('id', id)
    .maybeSingle();
  if (!project) notFound();

  const envs = ((project.environments ?? []) as Env[]).sort((a, b) => ENV_ORDER.indexOf(a.name) - ENV_ORDER.indexOf(b.name));
  const have = Object.fromEntries(envs.map((e) => [e.name, e.base_url]));
  const missing = ENV_ORDER.filter((n) => !have[n]);

  return (
    <>
      <Link href="/app" className="back">← {t.back}</Link>
      <div className="page-head">
        <h1>{project.name}</h1>
        {project.description ? <p className="lead">{project.description}</p> : null}
      </div>
      <Message locale={locale} code={sp.m} />

      <section className="card map">
        <h2>{t.environments}</h2>
        <p className="muted">{t.environmentsLead}</p>
        <EnvLine have={have} labels={t.envNames} />
      </section>

      <div className="two">
        <section className="card">
          <ul className="env-list">
            {envs.map((e, i) => (
              <li key={e.id} className="rise" style={{ ['--i' as string]: i }}>
                <span className={`dot dot-${e.name}`} aria-hidden="true" />
                <span className="env-name">{t.envNames[e.name]}</span>
                <a className="mono" href={e.base_url} target="_blank" rel="noopener noreferrer">{e.base_url}</a>
                <form action={deleteEnvironment}>
                  <input type="hidden" name="project_id" value={project.id} />
                  <input type="hidden" name="environment_id" value={e.id} />
                  <button className="btn btn-ghost btn-sm" aria-label={`${t.delete} ${t.envNames[e.name]}`}>{t.delete}</button>
                </form>
              </li>
            ))}
          </ul>
        </section>

        {missing.length ? (
          <form action={addEnvironment} className="card form ticket">
            <h2>{t.addEnvironment}</h2>
            <input type="hidden" name="project_id" value={project.id} />
            <label>
              <span>{t.environments}</span>
              <select name="name" defaultValue={missing[0]}>
                {missing.map((n) => (
                  <option key={n} value={n}>{t.envNames[n]}</option>
                ))}
              </select>
            </label>
            <label>
              <span>{t.baseUrl}</span>
              <input name="base_url" type="url" required maxLength={500} placeholder="https://" inputMode="url" />
            </label>
            <button className="btn btn-primary">{t.add}</button>
          </form>
        ) : null}
      </div>

      <section className="card next">
        <span className="chip chip-pen">{t.comingNext}</span>
        <p>{t.comingNextText}</p>
      </section>

      <details className="danger">
        <summary>{t.deleteProject}</summary>
        <form action={deleteProject} className="form">
          <p className="muted">{t.deleteProjectConfirm}</p>
          <input type="hidden" name="project_id" value={project.id} />
          <input name="confirm_name" required aria-label={t.projectName} placeholder={project.name} autoComplete="off" />
          <button className="btn btn-danger">{t.deleteProject}</button>
        </form>
      </details>
    </>
  );
}
