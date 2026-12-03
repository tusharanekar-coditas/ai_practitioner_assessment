import type {
  CreateServiceInput,
  Paginated,
  ServiceDetail,
  ServiceStatusFilter,
  UpdateServiceInput,
} from '@im/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface ServiceFilters {
  q: string;
  status: ServiceStatusFilter;
  page: number;
  pageSize: number;
}

/** Query string for `GET /services`. An empty search is left out. */
export function servicesQueryString(filters: ServiceFilters): string {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set('q', filters.q.trim());
  params.set('status', filters.status);
  params.set('page', String(filters.page));
  params.set('pageSize', String(filters.pageSize));
  return params.toString();
}

/** Catalog list. Query key `['services', filters]` (contract C6). */
export function useServices(filters: ServiceFilters) {
  return useQuery({
    queryKey: ['services', filters],
    queryFn: ({ signal }) =>
      api.get<Paginated<ServiceDetail>>(`/services?${servicesQueryString(filters)}`, signal),
    placeholderData: keepPreviousData,
  });
}

/** Admin actions on the catalog (UC-9). Each one refreshes every cached service list when it succeeds. */
export function useServiceMutations() {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['services'] });

  const create = useMutation({
    mutationFn: (input: CreateServiceInput) => api.post<ServiceDetail>('/services', input),
    onSuccess: refresh,
  });
  const update = useMutation({
    mutationFn: ({ id, ...input }: UpdateServiceInput & { id: string }) =>
      api.patch<ServiceDetail>(`/services/${id}`, input),
    onSuccess: refresh,
  });
  const archive = useMutation({
    mutationFn: ({ id }: { id: string }) => api.post<ServiceDetail>(`/services/${id}/archive`),
    onSuccess: refresh,
  });
  const restore = useMutation({
    mutationFn: ({ id }: { id: string }) => api.post<ServiceDetail>(`/services/${id}/restore`),
    onSuccess: refresh,
  });
  return { create, update, archive, restore };
}
