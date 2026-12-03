import type {
  ActionItemView,
  ActionStatus,
  ActionType,
  ChangeActionStatusInput,
  CreateActionItemInput,
  Paginated,
  UpdateActionItemInput,
} from '@im/shared';
import { api } from '@/lib/api';
import { localToday } from './localToday';

/** Filters of the My actions page. `overdueOnly` becomes `dueBefore = local today` when the request is made. */
export interface MyActionFilters {
  status: ActionStatus[] | 'ALL';
  type?: ActionType;
  overdueOnly: boolean;
  sort: 'dueDate' | 'createdAt' | 'updatedAt';
  order: 'asc' | 'desc';
}

export const DEFAULT_MY_FILTERS: MyActionFilters = {
  status: ['OPEN', 'IN_PROGRESS'],
  overdueOnly: false,
  sort: 'dueDate',
  order: 'asc',
};

/** Typed calls to the actions API (actions spec section 8). Everything goes through `lib/api.ts` (CONTEXT.md section 6.8). */
export const actionsApi = {
  /** The panel reads the whole list at once: an incident has few actions (plan section 5.1). */
  listForIncident: (incidentId: string, signal?: AbortSignal) =>
    api.get<Paginated<ActionItemView>>(`/incidents/${incidentId}/action-items?pageSize=100`, signal),
  create: (incidentId: string, input: CreateActionItemInput) =>
    api.post<ActionItemView>(`/incidents/${incidentId}/action-items`, input),
  update: (actionId: string, input: UpdateActionItemInput) =>
    api.patch<ActionItemView>(`/action-items/${actionId}`, input),
  changeStatus: (actionId: string, status: ChangeActionStatusInput['status']) =>
    api.post<ActionItemView>(`/action-items/${actionId}/status`, { status }),
  listMine: (filters: MyActionFilters, signal?: AbortSignal) => {
    const params = new URLSearchParams({
      status: filters.status === 'ALL' ? 'ALL' : filters.status.join(','),
      sort: filters.sort,
      order: filters.order,
      pageSize: '100',
    });
    if (filters.type) params.set('type', filters.type);
    if (filters.overdueOnly) params.set('dueBefore', localToday());
    return api.get<Paginated<ActionItemView>>(`/me/action-items?${params.toString()}`, signal);
  },
};
