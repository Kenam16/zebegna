'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';

/**
 * While a run is in progress: asks the server to drive it (once, if it is still queued) and
 * re-renders the page every 1.5 s so each step appears as it happens.
 */
export function LiveRefresh({ active, runId, queued }: { active: boolean; runId?: string; queued?: boolean }) {
  const router = useRouter();
  const driven = useRef(false);
  useEffect(() => {
    if (!active) return;
    if (queued && runId && !driven.current) {
      driven.current = true;
      fetch(`/api/runs/${runId}/drive`, { method: 'POST' })
        .catch(() => {})
        .finally(() => router.refresh());
    }
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh();
    }, 1500);
    return () => clearInterval(id);
  }, [active, queued, runId, router]);
  return null;
}
