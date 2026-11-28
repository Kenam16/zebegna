// Zebegna journey schema v1: the shared, versioned description of a user journey.
// The builder writes it, the runner executes it, and the exporter turns it into Playwright code.
import { z } from 'zod';

export const SCHEMA_VERSION = 1 as const;

/** How a step finds an element. Ordered by robustness: role/label/text/testid before raw CSS. */
export const Locator = z.discriminatedUnion('by', [
  z.object({ by: z.literal('role'), role: z.string().min(1).max(40), name: z.string().max(200).optional() }),
  z.object({ by: z.literal('label'), value: z.string().min(1).max(200) }),
  z.object({ by: z.literal('text'), value: z.string().min(1).max(200), exact: z.boolean().optional() }),
  z.object({ by: z.literal('testid'), value: z.string().min(1).max(200) }),
  z.object({ by: z.literal('placeholder'), value: z.string().min(1).max(200) }),
  z.object({ by: z.literal('css'), value: z.string().min(1).max(500) }),
]);
export type Locator = z.infer<typeof Locator>;

/** A value typed into a field: literal text, or a reference to an encrypted secret (never stored in the journey). */
const Value = z.union([
  z.object({ text: z.string().max(2000) }),
  z.object({ secret: z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/, 'Secret names use CAPITALS_AND_UNDERSCORES') }),
]);

const base = {
  id: z.string().min(1).max(40),
  note: z.string().max(200).optional(),
  timeoutMs: z.number().int().min(100).max(60_000).optional(),
};

export const Step = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.literal('goto'), path: z.string().max(500).regex(/^\//, 'Paths start with /') }),
  z.object({ ...base, kind: z.literal('click'), target: Locator }),
  z.object({ ...base, kind: z.literal('fill'), target: Locator, value: Value }),
  z.object({ ...base, kind: z.literal('select'), target: Locator, option: z.string().min(1).max(200) }),
  z.object({ ...base, kind: z.literal('press'), key: z.string().min(1).max(40) }),
  z.object({ ...base, kind: z.literal('wait'), ms: z.number().int().min(50).max(10_000) }),
  z.object({ ...base, kind: z.literal('expect-visible'), target: Locator }),
  z.object({ ...base, kind: z.literal('expect-text'), target: Locator, contains: z.string().min(1).max(500) }),
  z.object({ ...base, kind: z.literal('expect-url'), contains: z.string().min(1).max(500) }),
]);
export type Step = z.infer<typeof Step>;

export const ASSERTION_KINDS = ['expect-visible', 'expect-text', 'expect-url'] as const;

export const Journey = z
  .object({
    version: z.literal(SCHEMA_VERSION),
    name: z.string().min(1).max(80),
    steps: z.array(Step).min(1).max(100),
  })
  .superRefine((j, ctx) => {
    const seen = new Set<string>();
    j.steps.forEach((s, i) => {
      if (seen.has(s.id)) ctx.addIssue({ code: 'custom', path: ['steps', i, 'id'], message: `Duplicate step id "${s.id}"` });
      seen.add(s.id);
    });
  });
export type Journey = z.infer<typeof Journey>;

/** A journey that never checks anything can't fail, so it proves nothing. The builder warns before saving one. */
export function hasAssertion(j: Pick<Journey, 'steps'>): boolean {
  return j.steps.some((s) => (ASSERTION_KINDS as readonly string[]).includes(s.kind));
}

/** Names of the secrets a journey needs, so the app can check they exist before a run. */
export function secretsUsed(j: Pick<Journey, 'steps'>): string[] {
  const names = new Set<string>();
  for (const s of j.steps) if (s.kind === 'fill' && 'secret' in s.value) names.add(s.value.secret);
  return [...names].sort();
}
