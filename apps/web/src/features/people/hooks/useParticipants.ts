import { useQuery } from '@tanstack/react-query';
import { incidentKeys } from '@/features/incidents/hooks/keys';
import { peopleApi } from '../api';

/**
 * The participants of one incident (UC-8). Query key `['incidents','detail',id,'participants']` (contract C6), the same
 * key `realtime` invalidates. Reads up to 100 people at once.
 */
export function useParticipants(incidentId: string) {
  return useQuery({
    queryKey: incidentKeys.participants(incidentId),
    queryFn: ({ signal }) => peopleApi.list(incidentId, signal),
    select: (page) => page.items,
  });
}
