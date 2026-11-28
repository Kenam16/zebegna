import 'server-only';
import { chromium, type Browser } from 'playwright-core';
import { BROWSER_ARGS } from '@zebegna/runner';

/** On Vercel: the serverless Chromium build. On a developer machine: the installed Chrome (or CHROME_PATH). */
export async function launchBrowser(): Promise<Browser> {
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    const sparticuz = (await import('@sparticuz/chromium')).default;
    return chromium.launch({
      executablePath: await sparticuz.executablePath(),
      args: [...sparticuz.args, ...BROWSER_ARGS],
      headless: true,
    });
  }
  if (process.env.CHROME_PATH) return chromium.launch({ executablePath: process.env.CHROME_PATH, args: BROWSER_ARGS, headless: true });
  return chromium.launch({ channel: 'chrome', args: BROWSER_ARGS, headless: true });
}
