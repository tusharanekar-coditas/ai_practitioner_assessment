import type {
  ChangeSeverityInput,
  ChangeStatusInput,
  DeclareIncidentInput,
  IncidentDetail,
  IncidentSort,
  IncidentStats,
  IncidentStatus,
  IncidentSummary,
  Paginated,
  ReplaceServicesInput,
  Severity,
  TimelineEntryView,
  UpdateIncidentInput,
} from '@im/shared';
import { api } from '@/lib/api';

/** Filters of the incident list (INC-7). They live in the URL query of the list page and in the query key. */
export interface IncidentFilters {
  status: IncidentStatus[];
  severity: Severity[];
  serviceId: string[];
  sort: IncidentSort;
  page: number;
  pageSize: number;
}

export const DEFAULT_INCIDENT_FILTERS: IncidentFilters = {
  status: [],
  severity: [],
  serviceId: [],
  sort: 'createdAt:desc',
  page: 1,
  pageSize: 20,
};

/** Query string for `GET /incidents`. Multi-value filters become repeated params (`?status=A&status=B`). */
export function incidentsQueryString(filters: IncidentFilters): string {
  const params = new URLSearchParams();
  for (const s of filters.status) params.append('status', s);
  for (const s of filters.severity) params.append('severity', s);
  for (const id of filters.serviceId) params.append('serviceId', id);
  params.set('sort', filters.sort);
  params.set('page', String(filters.page));
  params.set('pageSize', String(filters.pageSize));
  return params.toString();
}

/** Typed calls to the incidents API (spec section 8). Everything goes through `lib/api.ts` (CONTEXT.md section 6.8). */
export const incidentsApi = {
  list: (filters: IncidentFilters, signal?: AbortSignal) =>
    api.get<Paginated<IncidentSummary>>(`/incidents?${incidentsQueryString(filters)}`, signal),
  /** `ref` is the readable number (`INC-0042`) or the UUID. */
  get: (ref: string, signal?: AbortSignal) =>
    api.get<IncidentDetail>(`/incidents/${encodeURIComponent(ref)}`, signal),
  stats: (signal?: AbortSignal) => api.get<IncidentStats>('/incidents/stats', signal),
  timeline: (id: string, order: 'asc' | 'desc', signal?: AbortSignal) =>
    api.get<Paginated<TimelineEntryView>>(`/incidents/${id}/timeline?order=${order}&pageSize=100`, signal),
  declare: (input: DeclareIncidentInput) => api.post<IncidentDetail>('/incidents', input),
  changeSeverity: (id: string, input: ChangeSeverityInput) =>
    api.post<IncidentDetail>(`/incidents/${id}/severity`, input),
  changeStatus: (id: string, input: ChangeStatusInput) =>
    api.post<IncidentDetail>(`/incidents/${id}/status`, input),
  replaceServices: (id: string, input: ReplaceServicesInput) =>
    api.put<IncidentDetail>(`/incidents/${id}/services`, input),
  update: (id: string, input: UpdateIncidentInput) => api.patch<IncidentDetail>(`/incidents/${id}`, input),
};
