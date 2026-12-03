import type { ActionItemView, CreateActionItemInput, UpdateActionItemInput } from '@im/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { incidentKeys } from '@/features/incidents/hooks/keys';
import { actionsApi } from '../api';
import { shouldRefetchActionsAfter } from '../errorMessages';
import { myActionKeys } from './useMyActions';

/** What the hooks need to know about the action they change, to refresh the right keys. */
export interface ActionRef {
  id: string;
  incidentId: string;
  postmortemId: string | null;
}

export const refOf = (action: ActionItemView): ActionRef => ({
  id: action.id,
  incidentId: action.incident.id,
  postmortemId: action.postmortemId,
});

/**
 * Plan section 5.3: after a success the incident's actions, My actions (prefix) and the timeline are invalidated, plus
 * the postmortem key when the action is a postmortem follow-up (A18). After an error that means the screen is stale
 * (`INCIDENT_CLOSED`, `INVALID_TRANSITION`, `FORBIDDEN`) the same keys are refetched, so the truth shows next to the message.
 */
function useActionMutation<TVariables>(
  refFor: (variables: TVariables) => { incidentId: string; postmortemId: string | null },
  mutationFn: (variables: TVariables) => Promise<ActionItemView>,
) {
  const queryClient = useQueryClient();
  const refresh = ({ incidentId, postmortemId }: { incidentId: string; postmortemId: string | null }) =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: incidentKeys.actions(incidentId) }),
      queryClient.invalidateQueries({ queryKey: myActionKeys.all() }),
      queryClient.invalidateQueries({ queryKey: incidentKeys.timelineAll(incidentId) }),
      ...(postmortemId
        ? [queryClient.invalidateQueries({ queryKey: incidentKeys.postmortem(incidentId) })]
        : []),
    ]);
  return useMutation({
    mutationFn,
    onSuccess: async (_result, variables) => {
      await refresh(refFor(variables));
    },
    onError: (err, variables) => {
      if (shouldRefetchActionsAfter(err)) void refresh(refFor(variables));
    },
  });
}

/** Create an action on an incident (UC-1). */
export function useCreateAction(incidentId: string) {
  return useActionMutation(
    () => ({ incidentId, postmortemId: null }),
    (input: CreateActionItemInput) => actionsApi.create(incidentId, input),
  );
}

/** Edit details or reassign (UC-3). */
export function useUpdateAction() {
  return useActionMutation(
    ({ action }: { action: ActionRef; input: UpdateActionItemInput }) => action,
    ({ action, input }) => actionsApi.update(action.id, input),
  );
}

/** Change status (UC-2). */
export function useChangeActionStatus() {
  return useActionMutation(
    ({ action }: { action: ActionRef; status: ActionItemView['status'] }) => action,
    ({ action, status }) => actionsApi.changeStatus(action.id, status),
  );
}
