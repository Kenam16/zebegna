import type { Metadata } from 'next';
import Link from 'next/link';
import { createProject } from '@/app/actions';
import { EnvLine, Message, type EnvName } from '@/components/ui';
import { getT } from '@/lib/i18n';
import { supabaseServer } from '@/lib/supabase';

export const metadata: Metadata = { title: 'Projects' };

type Row = { id: string; name: string; description: string; environments: { name: EnvName; base_url: string }[] };

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { locale, t } = await getT();
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const { data, error } = await supabase
    .from('projects')
    .select('id, name, description, environments(name, base_url)')
    .order('created_at', { ascending: true });
  const projects = (data ?? []) as Row[];

  return (
    <>
      <div className="page-head">
        <h1>{t.projects}</h1>
        <p className="lead">{t.projectsLead}</p>
      </div>
      <Message locale={locale} code={error ? 'generic' : sp.m} />

      <div className="projects">
        <ul className="project-list">
          {projects.length === 0 ? <li className="empty card">{t.noProjects}</li> : null}
          {projects.map((p, i) => {
            const have = Object.fromEntries(p.environments.map((e) => [e.name, e.base_url]));
            const prod = have.production ?? p.environments[0]?.base_url;
            return (
              <li key={p.id} className="project card rise" style={{ ['--i' as string]: i }}>
                <Link href={`/app/projects/${p.id}`} className="project-link">
                  <span className="project-name">{p.name}</span>
                  {prod ? <span className="mono muted">{prod.replace(/^https?:\/\//, '')}</span> : null}
                  {p.description ? <span className="project-desc">{p.description}</span> : null}
                  <EnvLine have={have} labels={t.envNames} compact />
                </Link>
              </li>
            );
          })}
        </ul>

        <form action={createProject} className="card form ticket">
          <h2>{t.newProject}</h2>
          <label>
            <span>{t.projectName}</span>
            <input name="name" required maxLength={80} />
          </label>
          <label>
            <span>{t.baseUrl}</span>
            <input name="base_url" type="url" required maxLength={500} placeholder="https://" inputMode="url" />
            <small>{t.baseUrlHint}</small>
          </label>
          <label>
            <span>{t.description} <em>{t.optional}</em></span>
            <textarea name="description" maxLength={500} rows={2} />
          </label>
          <button className="btn btn-primary">{t.create}</button>
        </form>
      </div>
    </>
  );
}
