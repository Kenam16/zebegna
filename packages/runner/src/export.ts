// Turns a journey into code a developer can keep, and a failed run into a bug report they can paste.
import type { Journey, Locator, Step } from '@zebegna/journey-schema';
import { describeStep, joinUrl } from './engine';

const q = (s: string) => JSON.stringify(s);
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

function locatorCode(l: Locator): string {
  switch (l.by) {
    case 'role': return `page.getByRole(${q(l.role)}${l.name ? `, { name: ${q(l.name)} }` : ''})`;
    case 'label': return `page.getByLabel(${q(l.value)})`;
    case 'text': return `page.getByText(${q(l.value)}${l.exact ? ', { exact: true }' : ''})`;
    case 'testid': return `page.getByTestId(${q(l.value)})`;
    case 'placeholder': return `page.getByPlaceholder(${q(l.value)})`;
    case 'css': return `page.locator(${q(l.value)})`;
  }
}

function stepCode(s: Step): string {
  switch (s.kind) {
    case 'goto': return `await page.goto(BASE_URL + ${q(s.path)});`;
    case 'click': return `await ${locatorCode(s.target)}.first().click();`;
    case 'fill':
      return 'secret' in s.value
        ? `await ${locatorCode(s.target)}.first().fill(process.env.${s.value.secret} ?? '');`
        : `await ${locatorCode(s.target)}.first().fill(${q(s.value.text)});`;
    case 'select': return `await ${locatorCode(s.target)}.first().selectOption(${q(s.option)});`;
    case 'press': return `await page.keyboard.press(${q(s.key)});`;
    case 'wait': return `await page.waitForTimeout(${s.ms});`;
    case 'expect-visible': return `await expect(${locatorCode(s.target)}.first()).toBeVisible();`;
    case 'expect-text': return `await expect(${locatorCode(s.target)}.filter({ hasText: ${q(s.contains)} }).first()).toBeVisible();`;
    case 'expect-url': return `await expect(page).toHaveURL(/${escapeRegExp(s.contains)}/);`;
  }
}

/** A Playwright test file equivalent to the journey. Secrets become environment variables, never values. */
export function toPlaywrightTest(journey: Journey, baseUrl: string): string {
  const secrets = [...new Set(journey.steps.flatMap((s) => (s.kind === 'fill' && 'secret' in s.value ? [s.value.secret] : [])))];
  const lines = [
    `// Exported from Zebegna: journey ${q(journey.name)}`,
    `// Run it with: npx playwright test${secrets.length ? `\n// Set these environment variables first: ${secrets.join(', ')}` : ''}`,
    `import { test, expect } from '@playwright/test';`,
    ``,
    `const BASE_URL = ${q(baseUrl.replace(/\/+$/, ''))};`,
    ``,
    `test(${q(journey.name)}, async ({ page }) => {`,
  ];
  journey.steps.forEach((s, i) => {
    lines.push(`  // ${i + 1}. ${describeStep(s).replace(/\n/g, ' ')}`);
    lines.push(`  ${stepCode(s)}`);
  });
  lines.push('});', '');
  return lines.join('\n');
}

export type ReportInput = {
  journey: Journey;
  baseUrl: string;
  environment: string;
  status: string;
  error?: string | null;
  finishedAt?: string | null;
  runUrl: string;
  steps: Array<{ idx: number; status: string; error?: string | null; url?: string | null; duration_ms?: number | null }>;
  consoleErrors?: string[];
  flaky?: boolean;
};

/** A plain Markdown bug report: what happened, how to reproduce it, and the evidence. */
export function toBugReport(r: ReportInput): string {
  const failed = r.steps.find((s) => s.status === 'failed');
  const failedStep = failed ? r.journey.steps[failed.idx] : undefined;
  const out = [
    `# ${r.status === 'passed' ? 'Run report' : 'Bug report'}: "${r.journey.name}" ${r.status === 'passed' ? 'passed' : 'failed'} on ${r.environment}`,
    ``,
    `- **Result:** ${r.status}${r.flaky ? ' (passed only on retry, so this journey is flaky)' : ''}`,
    `- **Website:** ${r.baseUrl}`,
    `- **When:** ${r.finishedAt ?? 'not finished'}`,
    `- **Full run with screenshots:** ${r.runUrl}`,
    ``,
  ];
  if (failed && failedStep) {
    out.push(
      `## What went wrong`,
      ``,
      `Step ${failed.idx + 1}, "${describeStep(failedStep)}", failed:`,
      ``,
      `> ${failed.error ?? r.error ?? 'No details'}`,
      ``,
      failed.url ? `The browser was on ${failed.url}.` : '',
      ``,
    );
  } else if (r.error) {
    out.push(`## What went wrong`, ``, `> ${r.error}`, ``);
  }
  out.push(`## Steps to reproduce`, ``);
  r.journey.steps.forEach((s, i) => {
    const res = r.steps.find((x) => x.idx === i);
    const mark = res?.status === 'passed' ? '✅' : res?.status === 'failed' ? '❌' : '⏭️';
    const where = s.kind === 'goto' ? ` (${joinUrl(r.baseUrl, s.path)})` : '';
    out.push(`${i + 1}. ${mark} ${describeStep(s)}${where}`);
  });
  if (failedStep) {
    out.push(``, `## Expected`, ``, `Step ${(failed?.idx ?? 0) + 1} succeeds and the journey continues.`);
  }
  if (r.consoleErrors?.length) {
    out.push(``, `## Browser console errors`, ``, '```', ...r.consoleErrors, '```');
  }
  out.push(``, `_Reported by Zebegna, automated journey testing._`, ``);
  return out.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n');
}
