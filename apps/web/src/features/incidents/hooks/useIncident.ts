import { useQuery } from '@tanstack/react-query';
import { incidentsApi } from '../api';
import { incidentKeys, normalizeRef } from './keys';

/**
 * One incident by readable number (`INC-0042`, any case) or UUID. Query key `['incidents','detail',ref]` (contract C6),
 * with `ref` normalized so every spelling shares one cache entry.
 */
export function useIncident(ref: string) {
  const key = normalizeRef(ref);
  return useQuery({
    queryKey: incidentKeys.detail(key),
    queryFn: ({ signal }) => incidentsApi.get(key, signal),
    retry: false,
  });
}
