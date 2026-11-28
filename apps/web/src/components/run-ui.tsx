import Link from 'next/link';
import type { Locator, Step } from '@zebegna/journey-schema';
import { fmt, type Dict } from '@/lib/i18n';

export type RunStatus = 'queued' | 'running' | 'passed' | 'failed' | 'timed_out' | 'cancelled' | 'error';
export const ACTIVE = new Set(['queued', 'running']);

function loc(l: Locator): string {
  switch (l.by) {
    case 'role': return l.name ? `${l.role} “${l.name}”` : l.role;
    case 'css': return l.value;
    default: return `“${l.value}”`;
  }
}

/** A short, mostly language-neutral summary: the translated action plus what it acts on. */
export function stepSummary(s: Step, t: Dict): { action: string; detail: string } {
  const action = t.b.kinds[s.kind];
  switch (s.kind) {
    case 'goto': return { action, detail: s.path };
    case 'click': case 'expect-visible': return { action, detail: loc(s.target) };
    case 'fill': return { action, detail: `${loc(s.target)} ← ${'secret' in s.value ? `🔒 ${s.value.secret}` : `“${s.value.text}”`}` };
    case 'select': return { action, detail: `${loc(s.target)} ← “${s.option}”` };
    case 'press': return { action, detail: s.key };
    case 'wait': return { action, detail: `${s.ms} ms` };
    case 'expect-text': return { action, detail: `${loc(s.target)} ∋ “${s.contains}”` };
    case 'expect-url': return { action, detail: `∋ “${s.contains}”` };
  }
}

export function Status({ status, t, flaky }: { status: string; t: Dict; flaky?: boolean }) {
  const label = t.run.status[status as keyof Dict['run']['status']] ?? status;
  return (
    <span className={`status st-${status}`}>
      <span className="status-dot" aria-hidden="true" />
      {label}
      {flaky ? <span className="flaky-tag" title={t.run.flaky}>~</span> : null}
    </span>
  );
}

export function ago(iso: string | null | undefined, t: Dict): string {
  if (!iso) return '';
  const s = Math.max(1, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (s < 60) return fmt(t.run.ago.s, { n: s });
  if (s < 3600) return fmt(t.run.ago.m, { n: Math.round(s / 60) });
  if (s < 86400) return fmt(t.run.ago.h, { n: Math.round(s / 3600) });
  return fmt(t.run.ago.d, { n: Math.round(s / 86400) });
}

export function seconds(ms: number | null | undefined) {
  return ms == null ? '' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export type RunListRow = { id: string; status: string; flaky: boolean; journey_name: string; created_at: string; duration_ms: number | null; trigger: string; environments?: { name: string } | null };

export function RunList({ runs, t, showJourney = true }: { runs: RunListRow[]; t: Dict; showJourney?: boolean }) {
  return (
    <ul className="run-list">
      {runs.map((r, i) => (
        <li key={r.id} className="rise" style={{ ['--i' as string]: i }}>
          <Link href={`/app/runs/${r.id}`}>
            <Status status={r.status} t={t} flaky={r.flaky} />
            {showJourney ? <span className="run-name">{r.journey_name}</span> : null}
            <span className="muted small">{r.environments?.name ? t.envNames[r.environments.name as keyof Dict['envNames']] : ''}</span>
            <span className="muted small">{t.run.trigger[r.trigger as 'manual' | 'schedule']}</span>
            <span className="grow" />
            <span className="muted small mono">{seconds(r.duration_ms)}</span>
            <span className="muted small">{ago(r.created_at, t)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
