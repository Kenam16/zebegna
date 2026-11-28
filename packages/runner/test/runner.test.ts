import http from 'node:http';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser } from 'playwright-core';
import { Journey } from '@zebegna/journey-schema';
import { BROWSER_ARGS, decryptSecret, encryptSecret, runJourney, startEgressProxy, toBugReport, toPlaywrightTest, type StepEvent } from '../src/index';

// A tiny "shop" served on 127.0.0.1. The real proxy must refuse it; a test-only proxy lets it through.
const SHOP = `<!doctype html><title>Shop</title>
<h1>Coffee shop</h1>
<form onsubmit="event.preventDefault(); if (document.getElementById('pw').value === 'hunter22') { location.hash = 'account'; document.getElementById('out').textContent = 'Welcome back'; } else { document.getElementById('out').textContent = 'Wrong password'; }">
  <label>Email <input id="em"></label>
  <label>Password <input id="pw" type="password"></label>
  <button>Sign in</button>
</form>
<p id="out" data-testid="out"></p>
<script>console.error('demo console error')</script>`;

let site: http.Server;
let siteUrl = '';
let browser: Browser | undefined;

beforeAll(async () => {
  site = http.createServer((req, res) => {
    if (req.url === '/missing') return res.writeHead(404).end('nope');
    res.writeHead(200, { 'content-type': 'text/html' }).end(SHOP);
  });
  await new Promise<void>((ok) => site.listen(0, '127.0.0.1', ok));
  siteUrl = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: BROWSER_ARGS });
  } catch {
    browser = undefined; // no Chrome on this machine: browser tests are skipped
  }
});
afterAll(async () => {
  await browser?.close();
  site.close();
});

async function viaProxy(proxyUrl: string, target: string): Promise<number> {
  return new Promise((ok, fail) => {
    const p = new URL(proxyUrl);
    http.get({ host: p.hostname, port: p.port, path: target, headers: { host: new URL(target).host } }, (r) => {
      r.resume();
      ok(r.statusCode ?? 0);
    }).on('error', fail);
  });
}

async function connectVia(proxyUrl: string, target: string): Promise<string> {
  const p = new URL(proxyUrl);
  return new Promise((ok, fail) => {
    const s = net.connect(Number(p.port), p.hostname, () => s.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`));
    s.once('data', (d) => {
      ok(d.toString().split('\r\n')[0]);
      s.destroy();
    });
    s.on('error', fail);
  });
}

describe('egress proxy', () => {
  it('refuses loopback, private and metadata addresses, and odd ports', async () => {
    const proxy = await startEgressProxy();
    expect(await viaProxy(proxy.url, `${siteUrl}/`)).toBe(403);
    expect(await viaProxy(proxy.url, 'http://169.254.169.254/latest/meta-data/')).toBe(403);
    expect(await connectVia(proxy.url, '10.0.0.5:443')).toMatch(/403/);
    expect(await connectVia(proxy.url, 'example.com:22')).toMatch(/403/);
    expect(proxy.blocked.length).toBe(4);
    await proxy.close();
  });

  it('refuses a public-looking hostname that resolves to a private address', async () => {
    const proxy = await startEgressProxy({ resolve: async () => ['93.184.215.14', '127.0.0.1'] });
    expect(await connectVia(proxy.url, 'sneaky.example.com:443')).toMatch(/403/);
    await proxy.close();
  });

  it('forwards allowed traffic to the address it checked, keeping the Host header', async () => {
    const port = Number(new URL(siteUrl).port);
    const proxy = await startEgressProxy({ isBlocked: () => false, allowedPorts: [port], resolve: async () => ['127.0.0.1'] });
    expect(await viaProxy(proxy.url, `http://shop.test:${port}/`)).toBe(200);
    expect(await connectVia(proxy.url, `shop.test:${port}`)).toMatch(/200/);
    await proxy.close();
  });
});

const LOGIN = Journey.parse({
  version: 1,
  name: 'Log in',
  steps: [
    { id: 'a', kind: 'goto', path: '/' },
    { id: 'b', kind: 'fill', target: { by: 'label', value: 'Email' }, value: { text: 'kena@example.com' } },
    { id: 'c', kind: 'fill', target: { by: 'label', value: 'Password' }, value: { secret: 'SHOP_PASSWORD' } },
    { id: 'd', kind: 'click', target: { by: 'role', role: 'button', name: 'Sign in' } },
    { id: 'e', kind: 'expect-text', target: { by: 'testid', value: 'out' }, contains: 'Welcome' },
    { id: 'f', kind: 'expect-url', contains: '#account' },
  ],
});

describe('engine (real Chrome)', () => {
  async function run(journey: Journey, secrets: Record<string, string>, proxyOpts?: Parameters<typeof startEgressProxy>[0]) {
    const port = Number(new URL(siteUrl).port);
    const proxy = await startEgressProxy(proxyOpts ?? { isBlocked: () => false, allowedPorts: [port] });
    const context = await browser!.newContext({ proxy: { server: proxy.url } });
    const events: StepEvent[] = [];
    try {
      const outcome = await runJourney({ context, baseUrl: siteUrl, journey, secrets, onStep: (e) => void events.push(e), stepTimeoutMs: 3000, blockedLog: proxy.blocked });
      return { outcome, events, blocked: proxy.blocked };
    } finally {
      await context.close();
      await proxy.close();
    }
  }

  it('passes a working login journey, step by step, with screenshots', async ({ skip }) => {
    if (!browser) skip();
    const { outcome, events } = await run(LOGIN, { SHOP_PASSWORD: 'hunter22' });
    expect(outcome.status).toBe('passed');
    const done = events.filter((e) => e.status !== 'running');
    expect(done.map((e) => e.status)).toEqual(['passed', 'passed', 'passed', 'passed', 'passed', 'passed']);
    expect(done[0].screenshot?.length).toBeGreaterThan(1000);
    expect(outcome.consoleErrors).toContain('demo console error');
  });

  it('fails at the right step with a plain explanation, and never leaks the secret', async ({ skip }) => {
    if (!browser) skip();
    const { outcome, events } = await run(LOGIN, { SHOP_PASSWORD: 'wrong-pass-123' });
    expect(outcome.status).toBe('failed');
    expect(outcome.failedIdx).toBe(4);
    expect(outcome.error).toContain('it says "Wrong password"');
    expect(JSON.stringify(events.map(({ screenshot, ...e }) => e))).not.toContain('wrong-pass-123');
    expect(events.filter((e) => e.status === 'skipped').map((e) => e.idx)).toEqual([5]);
  });

  it('explains a missing element and a missing secret', async ({ skip }) => {
    if (!browser) skip();
    const j = Journey.parse({ ...LOGIN, steps: [LOGIN.steps[0], { id: 'x', kind: 'click', target: { by: 'role', role: 'button', name: 'Pay now' } }] });
    expect((await run(j, {})).outcome.error).toContain(`Couldn't find button "Pay now"`);
    expect((await run(LOGIN, {})).outcome.error).toContain(`secret SHOP_PASSWORD hasn't been added`);
  });

  it('reports an HTTP error page as a failure', async ({ skip }) => {
    if (!browser) skip();
    const j = Journey.parse({ ...LOGIN, steps: [{ id: 'a', kind: 'goto', path: '/missing' }] });
    expect((await run(j, {})).outcome.error).toContain('HTTP 404');
  });

  it('is stopped by the real proxy when the site is on a private address', async ({ skip }) => {
    if (!browser) skip();
    const { outcome, blocked } = await run(LOGIN, {}, {});
    expect(outcome.status).toBe('failed');
    expect(outcome.error).toMatch(/Blocked|private|refused/i);
    expect(blocked.length).toBeGreaterThan(0);
  });
});

describe('explaining refusals', () => {
  it('says "not found" for a misspelled address instead of "private network"', async ({ skip }) => {
    if (!browser) skip();
    const proxy = await startEgressProxy();
    const context = await browser!.newContext({ proxy: { server: proxy.url } });
    try {
      const j = Journey.parse({ ...LOGIN, steps: [{ id: 'a', kind: 'goto', path: '/' }] });
      const outcome = await runJourney({ context, baseUrl: 'https://zebegna.invalid', journey: j, onStep: () => {}, blockedLog: proxy.blocked });
      expect(outcome.error).toContain('zebegna.invalid could not be found');
    } finally {
      await context.close();
      await proxy.close();
    }
  });
});

describe('exports', () => {
  it('writes a Playwright test that uses environment variables for secrets', () => {
    const code = toPlaywrightTest(LOGIN, 'https://shop.example.com/');
    expect(code).toContain(`const BASE_URL = "https://shop.example.com";`);
    expect(code).toContain(`await page.getByRole("button", { name: "Sign in" }).first().click();`);
    expect(code).toContain(`fill(process.env.SHOP_PASSWORD ?? '')`);
    expect(code).toContain(`await expect(page).toHaveURL(/#account/);`);
  });

  it('writes a bug report that points at the failed step', () => {
    const md = toBugReport({
      journey: LOGIN, baseUrl: 'https://shop.example.com', environment: 'production', status: 'failed', runUrl: 'https://zebegna.app/r/1',
      steps: [0, 1, 2, 3].map((idx) => ({ idx, status: 'passed' })).concat([{ idx: 4, status: 'failed', error: 'it says "Wrong password"' } as never]),
    });
    expect(md).toContain('Step 5, "Check that the element with test id "out" contains "Welcome"", failed');
    expect(md).toContain('1. ✅ Go to /');
    expect(md).toContain('6. ⏭️');
  });
});

describe('secrets', () => {
  const key = Buffer.alloc(32, 7).toString('base64');
  it('round-trips, and refuses a ciphertext moved to another project', () => {
    const c = encryptSecret('hunter22', key, 'p1', 'SHOP_PASSWORD');
    expect(c).not.toContain('hunter22');
    expect(decryptSecret(c, key, 'p1', 'SHOP_PASSWORD')).toBe('hunter22');
    expect(() => decryptSecret(c, key, 'p2', 'SHOP_PASSWORD')).toThrow();
  });
});
