// Runs the demo shop's ready-made journeys against a running copy of the app, with real Chrome.
// Usage: start the app (npm run build && npm run start -w apps/web), then
//   ZEBEGNA_E2E_URL=http://localhost:3000 npx vitest run tests/e2e
// The proxy here is a test-only one that allows localhost; production never does.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser } from 'playwright-core';
import { BROWSER_ARGS, runJourney, startEgressProxy, type StepEvent } from '@zebegna/runner';
import { DEMO_JOURNEYS, DEMO_PASSWORD } from '../../apps/web/src/lib/demo';

const BASE = process.env.ZEBEGNA_E2E_URL;
let browser: Browser;

describe.skipIf(!BASE)('demo shop journeys (end to end)', () => {
  beforeAll(async () => {
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: BROWSER_ARGS });
  });
  afterAll(async () => browser?.close());

  async function run(name: string) {
    const journey = DEMO_JOURNEYS.find((j) => j.name === name)!;
    const port = Number(new URL(BASE!).port || 80);
    const proxy = await startEgressProxy({ isBlocked: () => false, allowedPorts: [port] });
    const context = await browser.newContext({ proxy: { server: proxy.url } });
    const events: StepEvent[] = [];
    try {
      const outcome = await runJourney({ context, baseUrl: `${BASE}/demo/shop`, journey, secrets: { DEMO_PASSWORD }, onStep: (e) => void events.push(e), stepTimeoutMs: 8000 });
      return { outcome, events };
    } finally {
      await context.close();
      await proxy.close();
    }
  }

  it('buys a coffee', async () => {
    const { outcome } = await run('Find and buy a coffee');
    expect(outcome.error).toBeUndefined();
    expect(outcome.status).toBe('passed');
  });

  it('signs in with the secret password', async () => {
    expect((await run('Sign in to the shop')).outcome.status).toBe('passed');
  });

  it('catches the planted checkout bug at the confirmation step', async () => {
    const { outcome } = await run('Checkout with a planted bug');
    expect(outcome.status).toBe('failed');
    expect(outcome.failedIdx).toBe(9);
    expect(outcome.error).toContain('Order confirmed');
    expect(outcome.consoleErrors.join(' ')).toMatch(/confirm/);
  });
});
