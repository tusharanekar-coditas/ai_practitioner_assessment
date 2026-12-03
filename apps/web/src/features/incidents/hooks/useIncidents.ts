import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { incidentsApi, type IncidentFilters } from '../api';
import { incidentKeys } from './keys';

/** Incident list (INC-7). Query key `['incidents','list',filters]` (contract C6). */
export function useIncidents(filters: IncidentFilters) {
  return useQuery({
    queryKey: incidentKeys.list(filters),
    queryFn: ({ signal }) => incidentsApi.list(filters, signal),
    placeholderData: keepPreviousData,
  });
}
