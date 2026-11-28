import { describe, expect, it } from 'vitest';
import { Journey, hasAssertion, secretsUsed } from '../src/index';

const login = {
  version: 1,
  name: 'Log in',
  steps: [
    { id: 's1', kind: 'goto', path: '/login' },
    { id: 's2', kind: 'fill', target: { by: 'label', value: 'Email' }, value: { secret: 'SHOP_EMAIL' } },
    { id: 's3', kind: 'fill', target: { by: 'label', value: 'Password' }, value: { secret: 'SHOP_PASSWORD' } },
    { id: 's4', kind: 'click', target: { by: 'role', role: 'button', name: 'Sign in' } },
    { id: 's5', kind: 'expect-url', contains: '/account' },
  ],
};

describe('Journey schema', () => {
  it('accepts a valid login journey', () => {
    expect(Journey.safeParse(login).success).toBe(true);
  });

  it('rejects an unknown step kind, a duplicate id, a full URL in goto and a lower-case secret name', () => {
    const bad = (steps: unknown[]) => Journey.safeParse({ ...login, steps }).success;
    expect(bad([{ id: 'a', kind: 'hover', target: { by: 'text', value: 'x' } }])).toBe(false);
    expect(bad([login.steps[0], { ...login.steps[4], id: 's1' }])).toBe(false);
    expect(bad([{ id: 'a', kind: 'goto', path: 'https://evil.example/' }])).toBe(false);
    expect(bad([{ id: 'a', kind: 'fill', target: { by: 'label', value: 'E' }, value: { secret: 'my_pass' } }])).toBe(false);
  });

  it('rejects a journey from a future schema version', () => {
    expect(Journey.safeParse({ ...login, version: 2 }).success).toBe(false);
  });

  it('knows whether a journey checks anything', () => {
    expect(hasAssertion(login as Journey)).toBe(true);
    expect(hasAssertion({ steps: login.steps.slice(0, 4) } as Journey)).toBe(false);
  });

  it('lists the secrets a journey needs', () => {
    expect(secretsUsed(login as Journey)).toEqual(['SHOP_EMAIL', 'SHOP_PASSWORD']);
  });
});
