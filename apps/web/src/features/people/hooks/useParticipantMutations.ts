import type { AddParticipantInput, HandoffCommanderInput, JoinParticipantInput } from '@im/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { incidentKeys } from '@/features/incidents/hooks/keys';
import { peopleApi } from '../api';
import { shouldRefetchPeopleAfter } from '../errorMessages';

/**
 * Shared behaviour of the six people mutations (plan section 5.3): after a success the participants list is
 * invalidated; after an error that means the list is stale (for example `CONCURRENT_UPDATE`) it is refetched too, so
 * the screen shows the truth next to the message.
 */
function usePeopleMutation<TVariables, TResult>(
  incidentId: string,
  mutationFn: (variables: TVariables) => Promise<TResult>,
  extraInvalidations: () => readonly (readonly unknown[])[] = () => [],
) {
  const queryClient = useQueryClient();
  const invalidateParticipants = () =>
    queryClient.invalidateQueries({ queryKey: incidentKeys.participants(incidentId) });
  return useMutation({
    mutationFn,
    onSuccess: async () => {
      await Promise.all([
        invalidateParticipants(),
        ...extraInvalidations().map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      ]);
    },
    onError: (err) => {
      if (shouldRefetchPeopleAfter(err)) void invalidateParticipants();
    },
  });
}

/** Join as Responder or Observer (UC-1). */
export function useJoin(incidentId: string) {
  return usePeopleMutation(incidentId, (role: JoinParticipantInput['role']) =>
    peopleApi.join(incidentId, role),
  );
}

/** Leave the incident (UC-5). */
export function useLeave(incidentId: string) {
  return usePeopleMutation(incidentId, () => peopleApi.leave(incidentId));
}

/** IC adds a user (UC-2). */
export function useAddParticipant(incidentId: string) {
  return usePeopleMutation(incidentId, (input: AddParticipantInput) => peopleApi.add(incidentId, input));
}

/** IC changes someone's role, or a participant changes their own (UC-3, UC-4). */
export function useChangeRole(incidentId: string) {
  return usePeopleMutation(
    incidentId,
    ({ userId, role }: { userId: string; role: AddParticipantInput['role'] }) =>
      peopleApi.changeRole(incidentId, userId, role),
  );
}

/** IC removes a participant (UC-6). */
export function useRemoveParticipant(incidentId: string) {
  return usePeopleMutation(incidentId, (userId: string) => peopleApi.remove(incidentId, userId));
}

/**
 * IC hand-off or Admin reassign (UC-7). The header shows the IC, so the incident detail (cached under its number
 * and its id) and the lists are refreshed as well.
 */
export function useHandoff(incident: { id: string; number: string }) {
  return usePeopleMutation(
    incident.id,
    (input: HandoffCommanderInput) => peopleApi.handoff(incident.id, input),
    () => [
      incidentKeys.detail(incident.id),
      incidentKeys.detail(incident.number),
      incidentKeys.listAll(),
      incidentKeys.dashboard(),
    ],
  );
}
