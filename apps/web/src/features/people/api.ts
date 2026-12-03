import type {
  AddParticipantInput,
  HandoffCommanderInput,
  HandoffResult,
  JoinParticipantInput,
  Paginated,
  ParticipantView,
  UserSummary,
} from '@im/shared';
import { api } from '@/lib/api';

/** Typed calls to the people API (people spec section 7). Everything goes through `lib/api.ts` (CONTEXT.md section 6.8). */
export const peopleApi = {
  /** The web app reads the whole list at once: an incident has at most a few dozen people (NFR-3). */
  list: (incidentId: string, signal?: AbortSignal) =>
    api.get<Paginated<ParticipantView>>(`/incidents/${incidentId}/participants?pageSize=100`, signal),
  join: (incidentId: string, role: JoinParticipantInput['role']) =>
    api.post<ParticipantView>(`/incidents/${incidentId}/participants/me`, { role }),
  leave: (incidentId: string) => api.delete<void>(`/incidents/${incidentId}/participants/me`),
  add: (incidentId: string, input: AddParticipantInput) =>
    api.post<ParticipantView>(`/incidents/${incidentId}/participants`, input),
  changeRole: (incidentId: string, userId: string, role: AddParticipantInput['role']) =>
    api.patch<ParticipantView>(`/incidents/${incidentId}/participants/${userId}`, { role }),
  remove: (incidentId: string, userId: string) =>
    api.delete<void>(`/incidents/${incidentId}/participants/${userId}`),
  handoff: (incidentId: string, input: HandoffCommanderInput) =>
    api.post<HandoffResult>(`/incidents/${incidentId}/commander`, input),
  /** User picker for the add and reassign dialogs: active users whose name or email contains `q`. */
  searchUsers: (q: string, signal?: AbortSignal) =>
    api.get<Paginated<UserSummary>>(
      `/users?${new URLSearchParams({ q, isActive: 'true', pageSize: '20' }).toString()}`,
      signal,
    ),
};
