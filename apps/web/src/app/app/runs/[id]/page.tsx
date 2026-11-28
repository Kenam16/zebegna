import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import type { Step } from '@zebegna/journey-schema';
import { cancelRun, runNow } from '@/app/actions-journeys';
import { LiveRefresh } from '@/components/LiveRefresh';
import { ACTIVE, Status, ago, seconds, stepSummary } from '@/components/run-ui';
import { Message } from '@/components/ui';
import { fmt, getT, type Dict } from '@/lib/i18n';
import { supabaseServer } from '@/lib/supabase';
import { adminClient, runnerConfigured } from '@/server/admin';

export const metadata: Metadata = { title: 'Run' };

type StepRow = { idx: number; status: string; duration_ms: number | null; error: string | null; url: string | null; screenshot_path: string | null };

export default async function RunPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { locale, t } = await getT();
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const { data: run } = await supabase
    .from('runs')
    .select('id, status, flaky, trigger, journey_id, environment_id, journey_name, definition, base_url, error, console_errors, blocked_requests, created_at, started_at, finished_at, duration_ms, environments(name)')
    .eq('id', id)
    .maybeSingle();
  if (!run) notFound();
  const { data: stepRows } = await supabase.from('run_steps').select('idx, status, duration_ms, error, url, screenshot_path').eq('run_id', id).order('idx');
  const steps = (run.definition as { steps: Step[] }).steps;
  const byIdx = new Map((stepRows as StepRow[] | null ?? []).map((s) => [s.idx, s]));

  // Screenshots are private; the server signs short-lived links after RLS has shown this user may see the run.
  const shots = new Map<string, string>();
  const paths = (stepRows ?? []).map((s) => s.screenshot_path).filter(Boolean) as string[];
  if (paths.length && runnerConfigured()) {
    const { data } = await adminClient().storage.from('run-artifacts').createSignedUrls(paths, 900);
    for (const d of data ?? []) if (d.path && d.signedUrl) shots.set(d.path, d.signedUrl);
  }

  const active = ACTIVE.has(run.status);
  const current = steps.findIndex((_, i) => byIdx.get(i)?.status === 'running');
  const lastDone = Math.max(-1, ...[...byIdx.values()].filter((s) => s.status !== 'skipped').map((s) => s.idx));
  const trainAt = current >= 0 ? current : Math.max(0, lastDone);
  const envName = (run.environments as unknown as { name: string } | null)?.name ?? 'production';
  const consoleErrors = (run.console_errors as string[] | null) ?? [];

  return (
    <>
      <LiveRefresh active={active} runId={run.id} queued={run.status === 'queued'} />
      <Link href={`/app/journeys/${run.journey_id}`} className="back">← {run.journey_name}</Link>
      <div className="run-head">
        <div className="page-head">
          <h1>{run.journey_name}</h1>
          <p className="muted">
            <span className="chip">{t.envNames[envName as keyof Dict['envNames']]}</span>{' '}
            <span className="mono">{run.base_url}</span> · {t.run.trigger[run.trigger as 'manual' | 'schedule']} · {ago(run.created_at, t)}
            {run.duration_ms ? <> · {t.run.duration} {seconds(run.duration_ms)}</> : null}
          </p>
        </div>
        <div className={`stamp st-${run.status}${active ? '' : ' landed'}`} role="status" aria-live="polite">
          {t.run.status[run.status as keyof Dict['run']['status']]}
        </div>
      </div>
      <Message locale={locale} code={sp.m} />
      {active ? <p className="live"><span className="live-dot" aria-hidden="true" />{run.status === 'queued' ? t.run.waiting : t.run.live}</p> : null}
      {run.flaky ? <p className="msg msg-warn"><span className="msg-dot" aria-hidden="true" />{t.run.flaky}</p> : null}
      {run.error && !active ? <p className={`msg ${run.status === 'passed' ? 'msg-warn' : 'msg-error'}`}><span className="msg-dot" aria-hidden="true" />{run.error}</p> : null}

      <section className="card track-card" aria-label={t.b.steps}>
        <ol className="track" style={{ ['--n' as string]: steps.length, ['--at' as string]: trainAt }}>
          {steps.map((s, i) => {
            const r = byIdx.get(i);
            return (
              <li key={s.id} className={`station st-${r?.status ?? 'pending'}`} title={`${i + 1}. ${t.b.kinds[s.kind]}`}>
                <span className="station-dot" aria-hidden="true" />
                <span className="station-n">{i + 1}</span>
              </li>
            );
          })}
          {active || run.status !== 'queued' ? <li className={`train st-${run.status}`} aria-hidden="true" /> : null}
        </ol>
      </section>

      <ol className="step-list">
        {steps.map((s, i) => {
          const r = byIdx.get(i);
          const sum = stepSummary(s, t);
          const shot = r?.screenshot_path ? shots.get(r.screenshot_path) : undefined;
          return (
            <li key={s.id} className={`step-row card st-${r?.status ?? 'pending'}`}>
              <span className="step-n">{i + 1}</span>
              <div className="step-main">
                <div className="step-title">
                  <b>{sum.action}</b> <span className="mono">{sum.detail}</span>
                </div>
                <div className="step-meta">
                  {r ? <Status status={r.status} t={t} /> : null}
                  {r?.duration_ms != null ? <span className="muted small mono">{seconds(r.duration_ms)}</span> : null}
                  {r?.url && r.status !== 'running' ? <span className="muted small mono url">{r.url}</span> : null}
                </div>
                {r?.error ? <p className="step-error">{r.error}</p> : null}
              </div>
              {shot ? (
                <a href={shot} target="_blank" rel="noopener noreferrer" className="shot" title={t.run.openShot}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={shot} alt={`${fmt(t.run.step, { n: i + 1 })}: ${sum.action}`} loading="lazy" />
                </a>
              ) : null}
            </li>
          );
        })}
      </ol>

      {consoleErrors.length ? (
        <details className="card">
          <summary>{t.run.console} ({consoleErrors.length})</summary>
          <pre className="console">{consoleErrors.join('\n')}</pre>
        </details>
      ) : null}
      {run.blocked_requests ? <p className="muted small">🛡 {fmt(t.run.blocked, { n: run.blocked_requests })}</p> : null}

      <div className="actions">
        {active ? (
          <form action={cancelRun}>
            <input type="hidden" name="run_id" value={run.id} />
            <button className="btn btn-ghost">{t.run.cancel}</button>
          </form>
        ) : (
          <form action={runNow}>
            <input type="hidden" name="journey_id" value={run.journey_id} />
            <input type="hidden" name="environment_id" value={run.environment_id} />
            <button className="btn btn-primary">{t.run.again}</button>
          </form>
        )}
        {!active ? <a className="btn btn-ghost" href={`/app/runs/${run.id}/report`} download>{t.run.report}</a> : null}
        <a className="btn btn-ghost" href={`/app/journeys/${run.journey_id}/export?env=${run.environment_id}`} download>{t.run.code}</a>
      </div>
    </>
  );
}
