# Zebegna · ዘበኛ

Automated website journey testing and monitoring. Record a journey once (log in, search, check out); Zebegna walks it in a real browser on a schedule and tells you the moment a step breaks. English, አማርኛ and Afaan Oromoo.

## What works today (slice 1)

- Sign up, confirm by email, sign in, sign out
- Every user gets a free workspace; projects and environments (development, staging, production) inside it
- Website addresses are checked for safety before they are saved (see `docs/decisions/0002-target-safety.md`)
- The whole interface in English, Amharic and Afaan Oromoo

Coming next: the test runner, the journey builder, live run streaming, schedules, alerts.

## Layout

```
apps/web                  Next.js app (Vercel)
packages/net-guard        URL and IP safety checks, with tests
packages/journey-schema   The versioned journey format, with tests
supabase/migrations       Database schema and row-level security
tests/db                  Security tests that run the migrations on a real Postgres (PGlite)
scripts/migrate.mjs       Applies migrations to your Supabase database
```

## Run it

```
npm install
npm test            # 69 tests: URL safety, journey format, database security
npm run typecheck
npm run dev         # http://localhost:3000 (needs .env.local)
```

## Set up Supabase (free)

1. Create a project at supabase.com (Free plan). Save the database password somewhere safe.
2. Copy `.env.example` to `.env.local` and fill in the three values from your Supabase dashboard.
3. `npm run db:migrate`
4. Supabase → Authentication → URL Configuration: set the Site URL to your app's address and add `<your address>/auth/callback` to the redirect URLs (and `http://localhost:3000/auth/callback` for local work).

## Deploy (free)

Import the repository in Vercel, set **Root Directory** to `apps/web`, and add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Never add `DATABASE_URL` to Vercel.
