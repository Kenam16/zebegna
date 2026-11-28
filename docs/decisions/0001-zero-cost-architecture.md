# 0001 · Zero-cost architecture

**Status:** accepted · 2026-11-28

Zebegna must run on free tiers until it has paying users.

- **Web app:** Next.js on Vercel Hobby.
- **Data, auth, realtime, storage:** Supabase Free. Every row belongs to an organisation and row-level security decides access, so an app bug can't leak one customer's data to another.
- **Runner (slice 2):** a separate Vercel project running playwright-core with @sparticuz/chromium, one serverless call per run (5 min / 2 GB limits). Runs are queued in Postgres and claimed with `FOR UPDATE SKIP LOCKED`; `pg_cron` + `pg_net` tick every minute.
- **Email alerts:** Gmail SMTP to start.

Trade-off: no long-lived workers, so very long journeys are out of scope on the free plan. The queue design lets us move the runner to a paid worker later without changing the app.
