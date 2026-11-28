# Zebegna · ዘበኛ

Automated website journey testing and monitoring. Record a journey once (log in, search, check out); Zebegna walks it in a real browser on a schedule and tells you the moment a step breaks. English, አማርኛ and Afaan Oromoo.

## What it does

- **Journeys without code:** build steps like "Go to /login", "Type the secret SHOP_PASSWORD into Password", "Click button Sign in", "Check the address contains /account". Start from templates; export any journey as a Playwright test.
- **Real browser runs:** each run walks the journey in headless Chromium on Vercel, step by step, with a screenshot of every step and a plain-language reason when one fails.
- **Live view:** the run draws itself on a transit line, station by station, while it happens.
- **Honest results:** passed, failed, timed out, cancelled or error. A failed run is retried once; if the retry passes, the run is marked flaky.
- **Schedules and alerts:** run every hour to every day (free plan: 3 schedules). One email when a journey breaks, one when it recovers.
- **Bug reports:** download a Markdown report with the failing step, steps to reproduce and browser console errors.
- **Safe by design:** an egress proxy resolves DNS itself and refuses private, loopback, link-local and cloud-metadata addresses; test passwords are AES-256-GCM encrypted; schedules require a verified domain (DNS TXT or meta tag); row-level security on every table.
- **Demo shop:** a practice coffee shop with three ready-made journeys, one with a planted bug.
- **Three languages:** English, አማርኛ and Afaan Oromoo throughout.

## Layout

```
apps/web                  Next.js app and the runner endpoint (Vercel)
packages/runner           Egress proxy, Playwright engine, exports, secret encryption, with tests
packages/net-guard        URL and IP safety checks, with tests
packages/journey-schema   The versioned journey format, with tests
supabase/migrations       Database schema and row-level security
tests/db                  Security tests that run the migrations on a real Postgres (PGlite)
scripts/migrate.mjs       Applies migrations to your Supabase database
```

## Run it

```
npm install
npm test            # URL safety, journey format, database security, runner (real Chrome)
npm run typecheck
npm run dev         # http://localhost:3000 (needs .env.local)
```

## Set up Supabase (free)

1. Create a project at supabase.com (Free plan). Save the database password somewhere safe.
2. Copy `.env.example` to `.env.local` and fill in the three values from your Supabase dashboard.
3. `npm run db:migrate` (or paste each file in `supabase/migrations` into the SQL Editor, in order)
4. Set the runner address and password once, as described at the top of `supabase/migrations/0003_scheduler.sql`.
5. Supabase → Authentication → URL Configuration: set the Site URL to your app's address and add `<your address>/auth/callback` to the redirect URLs (and `http://localhost:3000/auth/callback` for local work).

## Deploy (free)

Import the repository in Vercel, set **Root Directory** to `apps/web`, and add the variables from `.env.example`: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SITE_URL`, `SUPABASE_SECRET_KEY`, `RUNNER_SECRET`, `ZEBEGNA_SECRET_KEY`, and optionally `SMTP_USER` / `SMTP_PASS` for email alerts. Never add `DATABASE_URL` to Vercel.

End-to-end check of the demo shop journeys against a running copy: `ZEBEGNA_E2E_URL=http://localhost:3000 npx vitest run tests/e2e`
