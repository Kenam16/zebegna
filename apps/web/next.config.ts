import type { NextConfig } from 'next';
import { join } from 'node:path';

const root = join(__dirname, '../..');

const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
];

const config: NextConfig = {
  poweredByHeader: false,
  transpilePackages: ['@zebegna/net-guard', '@zebegna/journey-schema', '@zebegna/runner'],
  // The browser runs in the runner endpoint: keep these as real node_modules, and ship Chromium's binary with it.
  serverExternalPackages: ['playwright-core', '@sparticuz/chromium'],
  outputFileTracingRoot: root,
  outputFileTracingIncludes: {
    '/api/runner/tick': ['../../node_modules/@sparticuz/chromium/bin/**/*', '../../node_modules/playwright-core/**/*'],
    '/api/runs/[id]/drive': ['../../node_modules/@sparticuz/chromium/bin/**/*', '../../node_modules/playwright-core/**/*'],
  },
  turbopack: { root },
  async headers() {
    return [{ source: '/(.*)', headers: securityHeaders }];
  },
};

export default config;
