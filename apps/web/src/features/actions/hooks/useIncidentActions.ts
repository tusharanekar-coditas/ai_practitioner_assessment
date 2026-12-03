import { useQuery } from '@tanstack/react-query';
import { incidentKeys } from '@/features/incidents/hooks/keys';
import { actionsApi } from '../api';

/**
 * The actions of one incident (UC-4), in server order. Query key `['incidents','detail',id,'actions']` (contract C6),
 * the same key `realtime` invalidates. Reads up to 100 at once.
 */
export function useIncidentActions(incidentId: string) {
  return useQuery({
    queryKey: incidentKeys.actions(incidentId),
    queryFn: ({ signal }) => actionsApi.listForIncident(incidentId, signal),
    select: (page) => page.items,
  });
}
