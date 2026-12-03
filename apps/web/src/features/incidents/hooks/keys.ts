import type { IncidentDetail } from '@im/shared';
import { formatIncidentNumber, parseIncidentRef } from '@im/shared';
import type { QueryClient } from '@tanstack/react-query';
import type { IncidentFilters } from '../api';

/** TanStack Query keys of the incidents feature (CONTEXT.md section 10 C6). `realtime` invalidates by these. */
export const incidentKeys = {
  list: (filters: IncidentFilters) => ['incidents', 'list', filters] as const,
  listAll: () => ['incidents', 'list'] as const,
  detail: (ref: string) => ['incidents', 'detail', ref] as const,
  timeline: (id: string, order: 'asc' | 'desc' = 'asc') =>
    ['incidents', 'detail', id, 'timeline', { order }] as const,
  /** people: `['incidents','detail',id,'participants']` (contract C6). */
  participants: (id: string) => ['incidents', 'detail', id, 'participants'] as const,
  /** actions: `['incidents','detail',id,'actions']` (contract C6). */
  actions: (id: string) => ['incidents', 'detail', id, 'actions'] as const,
  /** timeline-postmortem: `['incidents','detail',id,'postmortem']` (contract C6). */
  postmortem: (id: string) => ['incidents', 'detail', id, 'postmortem'] as const,
  timelineAll: (id: string) => ['incidents', 'detail', id, 'timeline'] as const,
  dashboard: () => ['dashboard'] as const,
};

/**
 * One cache key per incident: `inc-42` and `INC-0042` become `INC-0042`, a UUID is lower-cased. A mutation writes
 * the returned detail under the number and the id, so every way of opening the page sees the update.
 */
export function normalizeRef(ref: string): string {
  const parsed = parseIncidentRef(ref);
  if (!parsed) return ref;
  return parsed.kind === 'number' ? formatIncidentNumber(parsed.seq) : parsed.id;
}

/**
 * After a successful change: the returned detail replaces the cached one under both its number and its id, and the
 * lists, the dashboard counts and the incident's timeline are refetched.
 */
export function applyIncidentUpdate(queryClient: QueryClient, detail: IncidentDetail): Promise<unknown> {
  queryClient.setQueryData(incidentKeys.detail(detail.number), detail);
  queryClient.setQueryData(incidentKeys.detail(detail.id), detail);
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: incidentKeys.listAll() }),
    queryClient.invalidateQueries({ queryKey: incidentKeys.dashboard() }),
    queryClient.invalidateQueries({ queryKey: incidentKeys.timelineAll(detail.id) }),
  ]);
}
