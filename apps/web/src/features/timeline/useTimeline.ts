import { useQuery } from '@tanstack/react-query';
import { incidentsApi } from '@/features/incidents/api';
import { incidentKeys } from '@/features/incidents/hooks/keys';

/**
 * Timeline of one incident (early part of `timeline-postmortem`). Query key
 * `['incidents','detail',id,'timeline',{ order }]` (contract C6), so a change to the incident refetches it.
 */
export function useTimeline(incidentId: string, order: 'asc' | 'desc' = 'asc') {
  return useQuery({
    queryKey: incidentKeys.timeline(incidentId, order),
    queryFn: ({ signal }) => incidentsApi.timeline(incidentId, order, signal),
  });
}
