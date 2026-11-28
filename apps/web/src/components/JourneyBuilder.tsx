'use client';
import { useMemo, useState } from 'react';
import { Journey, hasAssertion, type Locator, type Step } from '@zebegna/journey-schema';
import { saveJourney } from '@/app/actions-journeys';
import type { Dict } from '@/lib/i18n';

type Kind = Step['kind'];
type By = Locator['by'];
const KINDS: Kind[] = ['goto', 'click', 'fill', 'select', 'press', 'wait', 'expect-visible', 'expect-text', 'expect-url'];
const BYS: By[] = ['role', 'label', 'text', 'testid', 'placeholder', 'css'];
const ROLES = ['button', 'link', 'heading', 'textbox', 'checkbox', 'radio', 'combobox', 'img', 'listitem', 'tab', 'menuitem', 'dialog', 'alert', 'main', 'navigation'];

const newId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function blank(kind: Kind): Step {
  const id = newId();
  switch (kind) {
    case 'goto': return { id, kind, path: '/' };
    case 'click': return { id, kind, target: { by: 'role', role: 'button', name: '' } };
    case 'fill': return { id, kind, target: { by: 'label', value: '' }, value: { text: '' } };
    case 'select': return { id, kind, target: { by: 'label', value: '' }, option: '' };
    case 'press': return { id, kind, key: 'Enter' };
    case 'wait': return { id, kind, ms: 1000 };
    case 'expect-visible': return { id, kind, target: { by: 'text', value: '' } };
    case 'expect-text': return { id, kind, target: { by: 'role', role: 'heading' }, contains: '' };
    case 'expect-url': return { id, kind, contains: '' };
  }
}

function template(name: 'blank' | 'page' | 'login' | 'search', secrets: string[]): Step[] {
  const secretOr = (want: RegExp): { secret: string } | { text: string } => {
    const s = secrets.find((n) => want.test(n));
    return s ? { secret: s } : { text: '' };
  };
  switch (name) {
    case 'blank': return [blank('goto')];
    case 'page': return [{ id: newId(), kind: 'goto', path: '/' }, { id: newId(), kind: 'expect-visible', target: { by: 'role', role: 'heading' } }];
    case 'login': return [
      { id: newId(), kind: 'goto', path: '/login' },
      { id: newId(), kind: 'fill', target: { by: 'label', value: 'Email' }, value: secretOr(/EMAIL|USER/) },
      { id: newId(), kind: 'fill', target: { by: 'label', value: 'Password' }, value: secretOr(/PASS/) },
      { id: newId(), kind: 'click', target: { by: 'role', role: 'button', name: 'Sign in' } },
      { id: newId(), kind: 'expect-url', contains: '/account' },
    ];
    case 'search': return [
      { id: newId(), kind: 'goto', path: '/' },
      { id: newId(), kind: 'fill', target: { by: 'role', role: 'searchbox' }, value: { text: '' } },
      { id: newId(), kind: 'press', key: 'Enter' },
      { id: newId(), kind: 'expect-text', target: { by: 'role', role: 'main' }, contains: '' },
    ];
  }
}

/** Empty optional fields are removed so the schema sees "not set" rather than "". */
function clean(steps: Step[]): Step[] {
  return steps.map((s) => {
    if ('target' in s && s.target.by === 'role' && !s.target.name) {
      const { name: _drop, ...target } = s.target;
      return { ...s, target } as Step;
    }
    return s;
  });
}

type Labels = Dict['b'];

export function JourneyBuilder({ projectId, journeyId, initial, secrets, t, optional }: {
  projectId: string;
  journeyId?: string;
  initial?: Journey;
  secrets: string[];
  t: Labels;
  optional: string;
}) {
  const kinds = t.kinds;
  const [name, setName] = useState(initial?.name ?? '');
  const [steps, setSteps] = useState<Step[]>(initial?.steps ?? template('page', secrets));
  const [bad, setBad] = useState<Set<number>>(new Set());
  const cleaned = useMemo(() => clean(steps), [steps]);
  const noAssert = !hasAssertion({ steps: cleaned });

  const update = (i: number, s: Step) => setSteps((all) => all.map((x, j) => (j === i ? s : x)));
  const move = (i: number, d: -1 | 1) => setSteps((all) => {
    const next = [...all];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    return next;
  });

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    const r = Journey.safeParse({ version: 1, name: name.trim(), steps: cleaned });
    if (!r.success) {
      e.preventDefault();
      setBad(new Set(r.error.issues.filter((i) => i.path[0] === 'steps').map((i) => Number(i.path[1]))));
      if (!name.trim()) document.getElementById('journey-name')?.focus();
    }
  }

  const locatorFields = (i: number, s: Extract<Step, { target: Locator }>) => {
    const l = s.target;
    const setL = (target: Locator) => update(i, { ...s, target } as Step);
    return (
      <div className="row">
        <label>
          <span>{t.findBy}</span>
          <select value={l.by} onChange={(e) => {
            const by = e.target.value as By;
            setL(by === 'role' ? { by, role: 'button', name: '' } : { by, value: 'value' in l ? l.value : l.name ?? '' } as Locator);
          }}>
            {BYS.map((b) => <option key={b} value={b}>{t.by[b]}</option>)}
          </select>
        </label>
        {l.by === 'role' ? (
          <>
            <label className="narrow">
              <span>{t.role}</span>
              <select value={l.role} onChange={(e) => setL({ ...l, role: e.target.value })}>
                {[...new Set([l.role, ...ROLES])].map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
            <label>
              <span>{t.accName} <em>{optional}</em></span>
              <input value={l.name ?? ''} onChange={(e) => setL({ ...l, name: e.target.value })} maxLength={200} />
            </label>
          </>
        ) : (
          <label>
            <span>{t.value}</span>
            <input value={l.value} onChange={(e) => setL({ ...l, value: e.target.value } as Locator)} maxLength={500} required />
          </label>
        )}
      </div>
    );
  };

  return (
    <form action={saveJourney} onSubmit={onSubmit} className="builder">
      <input type="hidden" name="project_id" value={projectId} />
      {journeyId ? <input type="hidden" name="journey_id" value={journeyId} /> : null}
      <input type="hidden" name="definition" value={JSON.stringify({ steps: cleaned })} />

      <div className="card form">
        <label>
          <span>{t.name}</span>
          <input id="journey-name" name="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
        </label>
        {!initial ? (
          <div className="templates">
            <span className="muted">{t.templates}</span>
            {(['page', 'login', 'search', 'blank'] as const).map((k) => (
              <button type="button" key={k} className="chip-btn" onClick={() => { setSteps(template(k, secrets)); setBad(new Set()); }}>{t.tpl[k]}</button>
            ))}
          </div>
        ) : null}
        <p className="muted small">{t.tip}</p>
      </div>

      <ol className="bsteps">
        {steps.map((s, i) => (
          <li key={s.id} className={`bstep card${bad.has(i) ? ' invalid' : ''}`}>
            <div className="bstep-head">
              <span className={`bnum k-${s.kind.startsWith('expect') ? 'check' : 'act'}`}>{i + 1}</span>
              <select aria-label={t.add} value={s.kind} onChange={(e) => update(i, { ...blank(e.target.value as Kind), id: s.id })}>
                {KINDS.map((k) => <option key={k} value={k}>{kinds[k]}</option>)}
              </select>
              <span className="grow" />
              <button type="button" className="icon" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t.up} title={t.up}>↑</button>
              <button type="button" className="icon" onClick={() => move(i, 1)} disabled={i === steps.length - 1} aria-label={t.down} title={t.down}>↓</button>
              <button type="button" className="icon danger" onClick={() => setSteps((all) => all.filter((_, j) => j !== i))} disabled={steps.length === 1} aria-label={t.remove} title={t.remove}>✕</button>
            </div>
            <div className="bstep-body form">
              {s.kind === 'goto' ? (
                <label>
                  <span>{t.path}</span>
                  <input className="mono-in" value={s.path} onChange={(e) => update(i, { ...s, path: e.target.value })} required maxLength={500} />
                  <small>{t.pathHint}</small>
                </label>
              ) : null}
              {'target' in s ? locatorFields(i, s) : null}
              {s.kind === 'fill' ? (
                <div className="row">
                  <label className="narrow">
                    <span>{t.typeWhat}</span>
                    <select value={'secret' in s.value ? 'secret' : 'text'} onChange={(e) => update(i, { ...s, value: e.target.value === 'secret' ? { secret: secrets[0] ?? 'PASSWORD' } : { text: '' } })}>
                      <option value="text">{t.plain}</option>
                      <option value="secret">{t.secret}</option>
                    </select>
                  </label>
                  {'secret' in s.value ? (
                    secrets.length ? (
                      <label>
                        <span>{t.secret}</span>
                        <select value={s.value.secret} onChange={(e) => update(i, { ...s, value: { secret: e.target.value } })}>
                          {[...new Set([s.value.secret, ...secrets])].map((n) => <option key={n} value={n}>{n}</option>)}
                        </select>
                      </label>
                    ) : <p className="muted small">{t.noSecretsYet}</p>
                  ) : (
                    <label>
                      <span>{t.plain}</span>
                      <input value={s.value.text} onChange={(e) => update(i, { ...s, value: { text: e.target.value } })} maxLength={2000} />
                    </label>
                  )}
                </div>
              ) : null}
              {s.kind === 'select' ? (
                <label><span>{t.option}</span><input value={s.option} onChange={(e) => update(i, { ...s, option: e.target.value })} required maxLength={200} /></label>
              ) : null}
              {s.kind === 'press' ? (
                <label><span>{t.key}</span><input className="mono-in" value={s.key} onChange={(e) => update(i, { ...s, key: e.target.value })} required maxLength={40} /></label>
              ) : null}
              {s.kind === 'wait' ? (
                <label><span>{t.ms}</span><input type="number" min={50} max={10000} value={s.ms} onChange={(e) => update(i, { ...s, ms: Number(e.target.value) })} /></label>
              ) : null}
              {s.kind === 'expect-text' || s.kind === 'expect-url' ? (
                <label><span>{t.contains}</span><input value={s.contains} onChange={(e) => update(i, { ...s, contains: e.target.value } as Step)} required maxLength={500} /></label>
              ) : null}
            </div>
          </li>
        ))}
      </ol>

      <div className="add-steps">
        <span className="muted">{t.add}</span>
        {KINDS.map((k) => (
          <button type="button" key={k} className={`chip-btn ${k.startsWith('expect') ? 'check' : ''}`} onClick={() => setSteps((all) => [...all, blank(k)])}>+ {kinds[k]}</button>
        ))}
      </div>

      {noAssert ? <p className="msg msg-warn" role="status"><span className="msg-dot" aria-hidden="true" />{t.noAssert}</p> : null}
      <div className="sticky-save">
        <button className="btn btn-primary">{t.save}</button>
      </div>
    </form>
  );
}
