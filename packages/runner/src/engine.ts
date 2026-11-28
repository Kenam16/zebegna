// Walks a journey in a real browser, one step at a time, reporting each step as it happens.
import type { BrowserContext, Locator as PwLocator, Page } from 'playwright-core';
import type { Journey, Locator, Step } from '@zebegna/journey-schema';

export type StepStatus = 'running' | 'passed' | 'failed' | 'skipped';
export type StepEvent = {
  idx: number;
  step: Step;
  label: string;
  status: StepStatus;
  durationMs?: number;
  error?: string;
  url?: string;
  screenshot?: Buffer;
};
export type RunStatus = 'passed' | 'failed' | 'timed_out' | 'cancelled' | 'error';
export type RunOutcome = { status: RunStatus; error?: string; failedIdx?: number; consoleErrors: string[] };

export type RunOptions = {
  context: BrowserContext;
  baseUrl: string;
  journey: Journey;
  secrets?: Record<string, string>;
  onStep: (e: StepEvent) => Promise<void> | void;
  isCancelled?: () => Promise<boolean>;
  stepTimeoutMs?: number;
  totalTimeoutMs?: number;
  /** The egress proxy's log of refused hosts, so a refusal can be explained precisely. */
  blockedLog?: Array<{ host: string; reason: string }>;
};

export function describeLocator(l: Locator): string {
  switch (l.by) {
    case 'role': return l.name ? `${l.role} "${l.name}"` : `the ${l.role}`;
    case 'label': return `the field labelled "${l.value}"`;
    case 'text': return `the text "${l.value}"`;
    case 'testid': return `the element with test id "${l.value}"`;
    case 'placeholder': return `the field with placeholder "${l.value}"`;
    case 'css': return `the element matching ${l.value}`;
  }
}

/** A short English description of a step, used in reports and exported code. The UI renders its own translated label. */
export function describeStep(s: Step): string {
  switch (s.kind) {
    case 'goto': return `Go to ${s.path}`;
    case 'click': return `Click ${describeLocator(s.target)}`;
    case 'fill': return `Type ${'secret' in s.value ? `the secret ${s.value.secret}` : `"${s.value.text}"`} into ${describeLocator(s.target)}`;
    case 'select': return `Choose "${s.option}" in ${describeLocator(s.target)}`;
    case 'press': return `Press ${s.key}`;
    case 'wait': return `Wait ${s.ms} ms`;
    case 'expect-visible': return `Check that ${describeLocator(s.target)} is visible`;
    case 'expect-text': return `Check that ${describeLocator(s.target)} contains "${s.contains}"`;
    case 'expect-url': return `Check that the address contains "${s.contains}"`;
  }
}

export function joinUrl(baseUrl: string, path: string): string {
  return baseUrl.replace(/\/+$/, '') + (path.startsWith('/') ? path : `/${path}`);
}

/** Steps act on the first match, so a page with two "Sign in" buttons doesn't fail on ambiguity. */
function resolveLocator(page: Page, l: Locator, first = true): PwLocator {
  let loc: PwLocator;
  switch (l.by) {
    case 'role': loc = page.getByRole(l.role as Parameters<Page['getByRole']>[0], l.name ? { name: l.name } : undefined); break;
    case 'label': loc = page.getByLabel(l.value); break;
    case 'text': loc = page.getByText(l.value, { exact: l.exact ?? false }); break;
    case 'testid': loc = page.getByTestId(l.value); break;
    case 'placeholder': loc = page.getByPlaceholder(l.value); break;
    case 'css': loc = page.locator(l.value); break;
  }
  return first ? loc.first() : loc;
}

class StepFailure extends Error {}

/** Turns Playwright's long technical errors into one plain sentence, with secret values masked. */
export function cleanError(err: unknown, step: Step, timeoutMs: number, secrets: string[], blockedLog: Array<{ host: string; reason: string }> = []): string {
  let msg = err instanceof Error ? err.message : String(err);
  msg = msg.replace(/\u001b\[[0-9;]*m/g, '');
  const isTimeout = (err instanceof Error && err.name === 'TimeoutError') || /Timeout \d+ms exceeded/.test(msg);
  if (err instanceof StepFailure) {
    // already plain
  } else if (isTimeout && 'target' in step) {
    msg = `Couldn't find ${describeLocator(step.target)} within ${Math.round(timeoutMs / 1000)} seconds.`;
  } else if (isTimeout && step.kind === 'expect-url') {
    msg = `The address never contained "${step.contains}" within ${Math.round(timeoutMs / 1000)} seconds.`;
  } else if (isTimeout) {
    msg = `The page didn't respond within ${Math.round(timeoutMs / 1000)} seconds.`;
  } else if (/ERR_PROXY_CONNECTION_FAILED/.test(msg)) {
    msg = 'Zebegna’s safety proxy could not be reached. This is a problem on Zebegna’s side, not your website’s.';
  } else if (/ERR_TUNNEL_CONNECTION_FAILED|403 Forbidden/.test(msg)) {
    const last = blockedLog[blockedLog.length - 1];
    if (last?.reason === 'could not resolve host') msg = `The website address ${last.host} could not be found (DNS lookup failed). Check it for typos.`;
    else if (last?.reason.startsWith('port')) msg = `Blocked: ${last.host} uses a ${last.reason}. Only ports 80 and 443 can be tested.`;
    else msg = `Blocked: ${last?.host ?? 'this address'} points to a private or reserved network, which Zebegna never visits.`;
  } else if (/ERR_NAME_NOT_RESOLVED/.test(msg)) {
    msg = 'This website address could not be found (DNS lookup failed).';
  } else if (/ERR_CONNECTION_REFUSED|ERR_CONNECTION_RESET|ERR_CONNECTION_CLOSED/.test(msg)) {
    msg = 'The website refused the connection.';
  } else if (/ERR_CERT|SSL/.test(msg)) {
    msg = 'The website’s security certificate is not valid.';
  } else {
    msg = msg.split('\n')[0].replace(/^[a-zA-Z.]+: /, '');
  }
  for (const s of secrets) if (s) msg = msg.split(s).join('•••');
  return msg.slice(0, 500);
}

async function snap(page: Page): Promise<Buffer | undefined> {
  try {
    return await page.screenshot({ type: 'jpeg', quality: 45, timeout: 5000 });
  } catch {
    return undefined;
  }
}

async function perform(page: Page, step: Step, baseUrl: string, secrets: Record<string, string>, timeout: number) {
  switch (step.kind) {
    case 'goto': {
      const res = await page.goto(joinUrl(baseUrl, step.path), { waitUntil: 'load', timeout });
      const blockedReason = res?.headers()['x-zebegna-blocked'];
      if (blockedReason) throw new StepFailure(`Blocked: this address points to a private or reserved network (${blockedReason}), which Zebegna never visits.`);
      if (res && res.status() >= 400) throw new StepFailure(`The page answered with HTTP ${res.status()}.`);
      return;
    }
    case 'click':
      return resolveLocator(page, step.target).click({ timeout });
    case 'fill': {
      let value: string;
      if ('secret' in step.value) {
        const v = secrets[step.value.secret];
        if (v === undefined) throw new StepFailure(`The secret ${step.value.secret} hasn't been added to this project.`);
        value = v;
      } else value = step.value.text;
      return resolveLocator(page, step.target).fill(value, { timeout });
    }
    case 'select':
      await resolveLocator(page, step.target).selectOption(step.option, { timeout });
      return;
    case 'press':
      return page.keyboard.press(step.key);
    case 'wait':
      return page.waitForTimeout(Math.min(step.ms, timeout));
    case 'expect-visible':
      return resolveLocator(page, step.target).waitFor({ state: 'visible', timeout });
    case 'expect-text':
      return resolveLocator(page, step.target, false).filter({ hasText: step.contains }).first()
        .waitFor({ state: 'visible', timeout })
        .catch(async (e) => {
          const actual = await resolveLocator(page, step.target).innerText({ timeout: 500 }).catch(() => null);
          if (actual !== null) throw new StepFailure(`Expected ${describeLocator(step.target)} to contain "${step.contains}", but it says "${actual.trim().replace(/\s+/g, ' ').slice(0, 120)}".`);
          throw e;
        });
    case 'expect-url':
      return page.waitForURL((u) => u.href.includes(step.contains), { timeout, waitUntil: 'commit' });
  }
}

export async function runJourney(o: RunOptions): Promise<RunOutcome> {
  const stepTimeout = o.stepTimeoutMs ?? 15_000;
  const deadline = Date.now() + (o.totalTimeoutMs ?? 180_000);
  const secrets = o.secrets ?? {};
  const secretValues = Object.values(secrets);
  const consoleErrors: string[] = [];
  const page = await o.context.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error' && consoleErrors.length < 20) consoleErrors.push(m.text().slice(0, 300));
  });
  page.on('pageerror', (e) => {
    if (consoleErrors.length < 20) consoleErrors.push(e.message.slice(0, 300));
  });

  const steps = o.journey.steps;
  const skipRest = async (from: number) => {
    for (let j = from; j < steps.length; j++) await o.onStep({ idx: j, step: steps[j], label: describeStep(steps[j]), status: 'skipped' });
  };

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const label = describeStep(step);
    if (o.isCancelled && (await o.isCancelled())) {
      await skipRest(i);
      return { status: 'cancelled', consoleErrors };
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      await skipRest(i);
      return { status: 'timed_out', error: 'The whole journey took longer than the time limit.', failedIdx: i, consoleErrors };
    }
    const timeout = Math.max(1000, Math.min(step.timeoutMs ?? stepTimeout, remaining));
    await o.onStep({ idx: i, step, label, status: 'running' });
    const t0 = Date.now();
    try {
      await perform(page, step, o.baseUrl, secrets, timeout);
      await o.onStep({ idx: i, step, label, status: 'passed', durationMs: Date.now() - t0, url: page.url(), screenshot: await snap(page) });
    } catch (err) {
      const error = cleanError(err, step, timeout, secretValues, o.blockedLog);
      await o.onStep({ idx: i, step, label, status: 'failed', durationMs: Date.now() - t0, url: page.url(), error, screenshot: await snap(page) });
      await skipRest(i + 1);
      const status: RunStatus = Date.now() >= deadline ? 'timed_out' : 'failed';
      return { status, error: `Step ${i + 1} (${label}): ${error}`, failedIdx: i, consoleErrors };
    }
  }
  return { status: 'passed', consoleErrors };
}
