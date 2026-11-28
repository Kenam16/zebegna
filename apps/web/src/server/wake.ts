import 'server-only';
// Kept separate from run-service so pages never load the browser libraries.

export function siteUrl() {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:3000')).replace(/\/$/, '');
}

/** Wakes the runner endpoint. Used right after a manual run is queued. */
export async function wakeRunner() {
  const secret = process.env.RUNNER_SECRET;
  if (!secret) return;
  try {
    await fetch(`${siteUrl()}/api/runner/tick`, { method: 'POST', headers: { authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(10_000) });
  } catch (e) {
    console.error('could not wake runner', e instanceof Error ? e.message : e);
  }
}
