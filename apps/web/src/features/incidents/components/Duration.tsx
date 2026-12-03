import { formatDuration, incidentDuration } from '@im/shared';
import { useEffect, useState } from 'react';

const TICK_MS = 30_000;

/** The current time, refreshed every `intervalMs` while `active`. */
export function useNow(active: boolean, intervalMs = TICK_MS): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!active) return;
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(timer);
  }, [active, intervalMs]);
  return now;
}

/**
 * How long the incident has lasted (OQ-4, P8): `createdAt` to `resolvedAt`, or to now while unresolved. It ticks
 * on its own while unresolved, so the page does not need refetching.
 */
export function Duration({ createdAt, resolvedAt }: { createdAt: string; resolvedAt: string | null }) {
  const now = useNow(resolvedAt === null);
  return <span>{formatDuration(incidentDuration(createdAt, resolvedAt, now))}</span>;
}
