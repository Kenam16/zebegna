import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { Journey } from '@zebegna/journey-schema';
import { addSchedule, deleteJourney, deleteSchedule, runNow, toggleSchedule } from '@/app/actions-journeys';
import { JourneyBuilder } from '@/components/JourneyBuilder';
import { RunList, type RunListRow } from '@/components/run-ui';
import { ENV_ORDER, Message, type EnvName } from '@/components/ui';
import { getT } from '@/lib/i18n';
import { supabaseServer } from '@/lib/supabase';
import { mailConfigured } from '@/server/mail';

export const metadata: Metadata = { title: 'Journey' };

export default async function JourneyPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { locale, t } = await getT();
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const { data: j } = await supabase.from('journeys').select('id, name, definition, project_id, projects(name)').eq('id', id).maybeSingle();
  if (!j) notFound();
  const journey = Journey.safeParse(j.definition);
  const [{ data: envs }, { data: secrets }, { data: runs }, { data: schedules }, { data: auth }] = await Promise.all([
    supabase.from('environments').select('id, name, base_url').eq('project_id', j.project_id),
    supabase.from('secrets').select('name').eq('project_id', j.project_id).order('name'),
    supabase.from('runs').select('id, status, flaky, journey_name, created_at, duration_ms, trigger, environments(name)').eq('journey_id', id).order('created_at', { ascending: false }).limit(10),
    supabase.from('schedules').select('id, every_minutes, enabled, alert_to, next_run_at, last_status, environment_id, environments(name)').eq('journey_id', id),
    supabase.auth.getUser(),
  ]);
  const environments = (envs ?? []).sort((a, b) => ENV_ORDER.indexOf(a.name as EnvName) - ENV_ORDER.indexOf(b.name as EnvName)).reverse();
  const projectName = (j.projects as unknown as { name: string } | null)?.name ?? '';

  return (
    <>
      <Link href={`/app/projects/${j.project_id}`} className="back">← {projectName}</Link>
      <div className="page-head">
        <h1>{j.name}</h1>
      </div>
      <Message locale={locale} code={sp.m} />

      <section className="card runbar">
        <form action={runNow} className="runbar-form">
          <input type="hidden" name="journey_id" value={j.id} />
          <label>
            <span className="muted small">{t.run.runOn}</span>
            <select name="environment_id" defaultValue={environments[0]?.id}>
              {environments.map((e) => <option key={e.id} value={e.id}>{t.envNames[e.name as EnvName]} · {e.base_url.replace(/^https?:\/\//, '')}</option>)}
            </select>
          </label>
          <button className="btn btn-primary btn-run">▶ {t.run.runNow}</button>
        </form>
        <a className="btn btn-ghost" href={`/app/journeys/${j.id}/export`} download>{t.run.code}</a>
      </section>

      <div className="two">
        <section>
          <h2 className="section-title">{t.j.edit}</h2>
          <JourneyBuilder projectId={j.project_id} journeyId={j.id} initial={journey.success ? journey.data : undefined} secrets={(secrets ?? []).map((s) => s.name)} t={t.b} optional={t.optional} />
        </section>
        <aside className="stack">
          <section className="card">
            <h2>{t.run.history}</h2>
            {runs?.length ? <RunList runs={runs as unknown as RunListRow[]} t={t} showJourney={false} /> : <p className="muted">{t.run.noHistory}</p>}
          </section>

          <section className="card" id="schedules">
            <h2>{t.sch.title}</h2>
            <p className="muted small">{t.sch.lead}</p>
            {!mailConfigured() ? <p className="muted small">✉ {t.sch.mailOff}</p> : null}
            <ul className="sched-list">
              {(schedules ?? []).map((s) => (
                <li key={s.id}>
                  <div>
                    <b>{t.sch.every} {t.sch.iv[String(s.every_minutes) as keyof typeof t.sch.iv]}</b> · {t.envNames[((s.environments as unknown as { name: string } | null)?.name ?? 'production') as EnvName]}
                    <div className="muted small">{s.enabled ? `${t.sch.next}: ${new Date(s.next_run_at).toLocaleString(locale === 'en' ? 'en-GB' : locale)}` : t.sch.paused}{s.alert_to ? ` · ✉ ${s.alert_to}` : ''}</div>
                  </div>
                  <form action={toggleSchedule}>
                    <input type="hidden" name="journey_id" value={j.id} />
                    <input type="hidden" name="schedule_id" value={s.id} />
                    <input type="hidden" name="enabled" value={String(!s.enabled)} />
                    <button className="btn btn-ghost btn-sm">{s.enabled ? t.sch.pause : t.sch.resume}</button>
                  </form>
                  <form action={deleteSchedule}>
                    <input type="hidden" name="journey_id" value={j.id} />
                    <input type="hidden" name="schedule_id" value={s.id} />
                    <button className="btn btn-ghost btn-sm" aria-label={t.delete}>✕</button>
                  </form>
                </li>
              ))}
            </ul>
            <form action={addSchedule} className="form">
              <input type="hidden" name="journey_id" value={j.id} />
              <div className="row">
                <label className="narrow">
                  <span>{t.sch.every}</span>
                  <select name="every_minutes" defaultValue="60">
                    {Object.entries(t.sch.iv).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                  </select>
                </label>
                <label>
                  <span>{t.run.runOn}</span>
                  <select name="environment_id">
                    {environments.map((e) => <option key={e.id} value={e.id}>{t.envNames[e.name as EnvName]}</option>)}
                  </select>
                </label>
              </div>
              <label>
                <span>{t.sch.alertTo}</span>
                <input name="alert_to" type="email" defaultValue={auth.user?.email ?? ''} maxLength={254} />
              </label>
              <button className="btn btn-ghost">{t.sch.add}</button>
            </form>
          </section>

          <details className="danger">
            <summary>{t.j.deleteJourney}</summary>
            <form action={deleteJourney} className="form">
              <input type="hidden" name="journey_id" value={j.id} />
              <input type="hidden" name="project_id" value={j.project_id} />
              <button className="btn btn-danger">{t.j.deleteJourney}</button>
            </form>
          </details>
        </aside>
      </div>
    </>
  );
}
