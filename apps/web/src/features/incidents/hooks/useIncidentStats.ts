import { useQuery } from '@tanstack/react-query';
import { incidentsApi } from '../api';
import { incidentKeys } from './keys';

/** Dashboard counts (INC-10). Query key `['dashboard']` (contract C6). */
export function useIncidentStats() {
  return useQuery({
    queryKey: incidentKeys.dashboard(),
    queryFn: ({ signal }) => incidentsApi.stats(signal),
  });
}
