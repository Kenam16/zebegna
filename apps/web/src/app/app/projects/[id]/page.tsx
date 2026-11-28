import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { addEnvironment, deleteEnvironment, deleteProject } from '@/app/actions';
import { addSecret, checkDomain, deleteSecret, startDomain } from '@/app/actions-journeys';
import { Status, ago } from '@/components/run-ui';
import { ENV_ORDER, EnvLine, Message, type EnvName } from '@/components/ui';
import { fmt, getT } from '@/lib/i18n';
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
    .select('id, name, description, is_demo, org_id, environments(id, name, base_url)')
    .eq('id', id)
    .maybeSingle();
  if (!project) notFound();

  const envs = ((project.environments ?? []) as Env[]).sort((a, b) => ENV_ORDER.indexOf(a.name) - ENV_ORDER.indexOf(b.name));
  const have = Object.fromEntries(envs.map((e) => [e.name, e.base_url]));
  const missing = ENV_ORDER.filter((n) => !have[n]);
  const hosts = [...new Set(envs.map((e) => new URL(e.base_url).hostname))];

  const [{ data: journeys }, { data: secrets }, { data: domains }, { data: lastRuns }] = await Promise.all([
    supabase.from('journeys').select('id, name, definition').eq('project_id', id).order('created_at'),
    supabase.from('secrets').select('id, name, created_at').eq('project_id', id).order('name'),
    supabase.from('domains').select('id, hostname, token, verified_at').eq('org_id', project.org_id).in('hostname', hosts.length ? hosts : ['-']),
    supabase.from('runs').select('journey_id, status, flaky, created_at').eq('project_id', id).order('created_at', { ascending: false }).limit(100),
  ]);
  const latest = new Map<string, { status: string; flaky: boolean; created_at: string }>();
  for (const r of lastRuns ?? []) if (!latest.has(r.journey_id)) latest.set(r.journey_id, r);

  return (
    <>
      <Link href="/app" className="back">← {t.back}</Link>
      <div className="page-head">
        <h1>
          {project.name} {project.is_demo ? <span className="chip chip-pen">{t.dash.demo}</span> : null}
        </h1>
        {project.description ? <p className="lead">{project.description}</p> : null}
      </div>
      <Message locale={locale} code={sp.m} />

      <section className="card map">
        <h2>{t.environments}</h2>
        <p className="muted">{t.environmentsLead}</p>
        <EnvLine have={have} labels={t.envNames} />
      </section>

      <section className="card">
        <div className="section-row">
          <div>
            <h2>{t.j.journeys}</h2>
            <p className="muted small">{t.j.journeysLead}</p>
          </div>
          <Link href={`/app/projects/${id}/journeys/new`} className="btn btn-primary">+ {t.j.newJourney}</Link>
        </div>
        {journeys?.length ? (
          <ul className="journey-list">
            {journeys.map((j, i) => {
              const last = latest.get(j.id);
              const n = ((j.definition as { steps?: unknown[] })?.steps ?? []).length;
              return (
                <li key={j.id} className="rise" style={{ ['--i' as string]: i }}>
                  <Link href={`/app/journeys/${j.id}`}>
                    <span className="journey-dots" aria-hidden="true">{Array.from({ length: Math.min(n, 12) }, (_, k) => <i key={k} />)}</span>
                    <span className="journey-name">{j.name}</span>
                    <span className="muted small">{fmt(t.j.steps, { n })}</span>
                    <span className="grow" />
                    {last ? <><Status status={last.status} t={t} flaky={last.flaky} /><span className="muted small">{ago(last.created_at, t)}</span></> : <span className="muted small">{t.j.never}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="empty">{t.j.noJourneys}</p>
        )}
      </section>

      <div className="two">
        <section className="card">
          <h2>{t.environments}</h2>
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
                {missing.map((n) => <option key={n} value={n}>{t.envNames[n]}</option>)}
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

      <div className="two">
        <section className="card" id="secrets">
          <h2>🔒 {t.sec.title}</h2>
          <p className="muted small">{t.sec.lead}</p>
          {secrets?.length ? (
            <ul className="secret-list">
              {secrets.map((s) => (
                <li key={s.id}>
                  <span className="mono">{s.name}</span>
                  <span className="muted mono">••••••••</span>
                  <span className="grow" />
                  <form action={deleteSecret}>
                    <input type="hidden" name="project_id" value={project.id} />
                    <input type="hidden" name="secret_id" value={s.id} />
                    <button className="btn btn-ghost btn-sm">{t.delete}</button>
                  </form>
                </li>
              ))}
            </ul>
          ) : <p className="muted">{t.sec.none}</p>}
          <form action={addSecret} className="form secret-form">
            <input type="hidden" name="project_id" value={project.id} />
            <div className="row">
              <label>
                <span>{t.sec.name}</span>
                <input name="name" required pattern="[A-Za-z][A-Za-z0-9_]{0,63}" placeholder="SHOP_PASSWORD" className="mono-in" autoComplete="off" />
                <small>{t.sec.nameHint}</small>
              </label>
              <label>
                <span>{t.sec.value}</span>
                <input name="value" type="password" required maxLength={1000} autoComplete="new-password" />
              </label>
            </div>
            <button className="btn btn-ghost">{t.sec.add}</button>
          </form>
        </section>

        <section className="card" id="domains">
          <h2>🛡 {t.dom.title}</h2>
          <p className="muted small">{t.dom.lead}</p>
          <ul className="domain-list">
            {hosts.map((h) => {
              const d = (domains ?? []).find((x) => x.hostname === h);
              return (
                <li key={h}>
                  <div className="domain-row">
                    <span className="mono">{h}</span>
                    <span className="grow" />
                    {d?.verified_at ? <span className="status st-passed"><span className="status-dot" />{t.dom.verified}</span> : <span className="status st-queued"><span className="status-dot" />{t.dom.notVerified}</span>}
                    {!d ? (
                      <form action={startDomain}>
                        <input type="hidden" name="project_id" value={project.id} />
                        <input type="hidden" name="hostname" value={h} />
                        <button className="btn btn-ghost btn-sm">{t.dom.start}</button>
                      </form>
                    ) : null}
                  </div>
                  {d && !d.verified_at ? (
                    <div className="verify-how">
                      <p className="small">{t.dom.how}</p>
                      <p className="small">{fmt(t.dom.dns, { name: `_zebegna.${h}` })}</p>
                      <code className="copy">zebegna-verify={d.token}</code>
                      <p className="small">{t.dom.meta}</p>
                      <code className="copy">{`<meta name="zebegna-verification" content="${d.token}">`}</code>
                      <form action={checkDomain}>
                        <input type="hidden" name="project_id" value={project.id} />
                        <input type="hidden" name="domain_id" value={d.id} />
                        <button className="btn btn-primary btn-sm">{t.dom.check}</button>
                      </form>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      </div>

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
