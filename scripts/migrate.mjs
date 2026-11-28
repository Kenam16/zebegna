// Applies supabase/migrations/*.sql to the database in DATABASE_URL, in order, once each.
// Usage: npm run db:migrate   (reads DATABASE_URL from the environment or from .env.local)
// It never prints the connection string or any other secret.
import postgres from 'postgres';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

for (const file of ['.env.local', 'apps/web/.env.local']) {
  const p = join(root, file);
  if (!existsSync(p)) continue;
  for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || process.env[m[1]]) continue;
    process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set. Copy .env.example to .env.local and fill it in (see README, "Set up Supabase").');
  process.exit(1);
}

const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
const sql = postgres(url, { ssl: local ? false : 'require', max: 1, onnotice: () => {} });
const dir = join(root, 'supabase/migrations');

try {
  // Kept outside the public schema so the Supabase API never exposes it.
  await sql`create schema if not exists zebegna_meta`;
  await sql`create table if not exists zebegna_meta.schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
  const done = new Set((await sql`select name from zebegna_meta.schema_migrations`).map((r) => r.name));
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) {
    if (done.has(f)) {
      console.log(`  already applied  ${f}`);
      continue;
    }
    await sql.begin(async (tx) => {
      await tx.unsafe(readFileSync(join(dir, f), 'utf8'));
      await tx`insert into zebegna_meta.schema_migrations (name) values (${f})`;
    });
    console.log(`  applied          ${f}`);
  }
  console.log('Database is up to date.');
} catch (err) {
  console.error(`Migration failed: ${err.message}`);
  process.exitCode = 1;
} finally {
  await sql.end();
}
