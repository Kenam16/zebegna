import type { Metadata } from 'next';
import Link from 'next/link';
import { createProject } from '@/app/actions';
import { createDemo } from '@/app/actions-journeys';
import { RunList, type RunListRow } from '@/components/run-ui';
import { EnvLine, Message, type EnvName } from '@/components/ui';
import { getT } from '@/lib/i18n';
import { supabaseServer } from '@/lib/supabase';

export const metadata: Metadata = { title: 'Dashboard' };

type Row = { id: string; name: string; description: string; is_demo: boolean; environments: { name: EnvName; base_url: string }[] };
const DONE = new Set(['passed', 'failed', 'timed_out', 'error']);

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { locale, t } = await getT();
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const since = new Date(Date.now() - 7 * 864e5).toISOString();
  const [{ data, error }, { data: week }, { data: recent }] = await Promise.all([
    supabase.from('projects').select('id, name, description, is_demo, environments(name, base_url)').order('created_at', { ascending: true }),
    supabase.from('runs').select('journey_id, status, flaky, created_at').gte('created_at', since).order('created_at', { ascending: false }).limit(2000),
    supabase.from('runs').select('id, status, flaky, journey_name, created_at, duration_ms, trigger, environments(name)').order('created_at', { ascending: false }).limit(8),
  ]);
  const projects = (data ?? []) as Row[];
  const runs = week ?? [];
  const finished = runs.filter((r) => DONE.has(r.status));
  const passRate = finished.length ? Math.round((finished.filter((r) => r.status === 'passed').length / finished.length) * 100) : null;
  const latest = new Map<string, string>();
  for (const r of runs) if (DONE.has(r.status) && !latest.has(r.journey_id)) latest.set(r.journey_id, r.status);
  const failing = [...latest.values()].filter((s) => s !== 'passed').length;
  const flaky = runs.filter((r) => r.flaky).length;

  // Seven bars, one per day, split into passed and not passed.
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(Date.now() - (6 - i) * 864e5);
    const key = d.toISOString().slice(0, 10);
    const dayRuns = finished.filter((r) => r.created_at.slice(0, 10) === key);
    return { key, label: d.toLocaleDateString(locale === 'en' ? 'en-GB' : locale, { weekday: 'short' }), pass: dayRuns.filter((r) => r.status === 'passed').length, fail: dayRuns.filter((r) => r.status !== 'passed').length };
  });
  const max = Math.max(1, ...days.map((d) => d.pass + d.fail));
  const hasDemo = projects.some((p) => p.is_demo);

  return (
    <>
      <div className="page-head">
        <h1>{t.dash.title}</h1>
        <p className="lead">{t.dash.lead}</p>
      </div>
      <Message locale={locale} code={error ? 'generic' : sp.m} />

      <section className="stats">
        <div className="stat card rise" style={{ ['--i' as string]: 0 }}><span className="stat-n">{runs.length}</span><span className="muted small">{t.dash.runs7}</span></div>
        <div className="stat card rise" style={{ ['--i' as string]: 1 }}><span className={`stat-n ${passRate === null ? '' : passRate >= 90 ? 'good' : 'bad'}`}>{passRate === null ? '·' : `${passRate}%`}</span><span className="muted small">{t.dash.passRate}</span></div>
        <div className="stat card rise" style={{ ['--i' as string]: 2 }}><span className={`stat-n ${failing ? 'bad' : ''}`}>{failing}</span><span className="muted small">{t.dash.failing}</span></div>
        <div className="stat card rise" style={{ ['--i' as string]: 3 }}><span className={`stat-n ${flaky ? 'warn' : ''}`}>{flaky}</span><span className="muted small">{t.dash.flaky}</span></div>
        <div className="stat card chart rise" style={{ ['--i' as string]: 4 }} aria-label={t.dash.perDay}>
          <div className="bars">
            {days.map((d, i) => (
              <div key={d.key} className="bar" title={`${d.label}: ${d.pass} ✓ / ${d.fail} ✕`} style={{ ['--i' as string]: i }}>
                <span className="bar-fail" style={{ height: `${(d.fail / max) * 100}%` }} />
                <span className="bar-pass" style={{ height: `${(d.pass / max) * 100}%` }} />
                <span className="bar-label">{d.label}</span>
              </div>
            ))}
          </div>
          <span className="muted small">{t.dash.perDay}</span>
        </div>
      </section>

      {!hasDemo ? (
        <section className="card demo-card">
          <div>
            <h2>☕ {t.dash.tryDemo}</h2>
            <p className="muted">{t.dash.tryDemoText}</p>
          </div>
          <form action={createDemo}>
            <button className="btn btn-primary">{t.dash.tryDemo}</button>
          </form>
        </section>
      ) : null}

      <div className="projects">
        <div className="stack">
          <h2 className="section-title">{t.projects}</h2>
          <ul className="project-list">
            {projects.length === 0 ? <li className="empty card">{t.noProjects}</li> : null}
            {projects.map((p, i) => {
              const have = Object.fromEntries(p.environments.map((e) => [e.name, e.base_url]));
              const prod = have.production ?? p.environments[0]?.base_url;
              return (
                <li key={p.id} className="project card rise" style={{ ['--i' as string]: i }}>
                  <Link href={`/app/projects/${p.id}`} className="project-link">
                    <span className="project-name">{p.name} {p.is_demo ? <span className="chip chip-pen">{t.dash.demo}</span> : null}</span>
                    {prod ? <span className="mono muted">{prod.replace(/^https?:\/\//, '')}</span> : null}
                    <EnvLine have={have} labels={t.envNames} compact />
                  </Link>
                </li>
              );
            })}
          </ul>
          <h2 className="section-title">{t.dash.recent}</h2>
          <section className="card">{recent?.length ? <RunList runs={recent as unknown as RunListRow[]} t={t} /> : <p className="muted">{t.dash.noRuns}</p>}</section>
        </div>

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
