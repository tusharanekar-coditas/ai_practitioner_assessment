import type {
  ChangeSeverityInput,
  ChangeStatusInput,
  DeclareIncidentInput,
  IncidentDetail,
  ReplaceServicesInput,
  UpdateIncidentInput,
} from '@im/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { incidentsApi } from '../api';
import { runStatusChangeHooks } from '../slots';
import { applyIncidentUpdate } from './keys';

/** Declare (UC-1). Refreshes the lists and the dashboard counts; the new incident's detail is cached from the response. */
export function useDeclareIncident() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: DeclareIncidentInput) => incidentsApi.declare(input),
    onSuccess: (detail) => applyIncidentUpdate(queryClient, detail),
  });
}

/** IC changes severity (UC-2). */
export function useChangeSeverity() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: ChangeSeverityInput & { id: string }) =>
      incidentsApi.changeSeverity(id, input),
    onSuccess: (detail) => applyIncidentUpdate(queryClient, detail),
  });
}

/**
 * IC changes status (UC-3). `incident` is the detail the user is looking at, so the hooks registered with
 * `registerStatusChangeHook` get the real `from` status (COM-4).
 */
export function useChangeStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ incident, ...input }: ChangeStatusInput & { incident: IncidentDetail }) =>
      incidentsApi.changeStatus(incident.id, input),
    onSuccess: async (detail, variables) => {
      await applyIncidentUpdate(queryClient, detail);
      runStatusChangeHooks({ incident: detail, from: variables.incident.status, to: detail.status });
    },
  });
}

/** IC or Responder replaces the affected services (UC-4). */
export function useReplaceServices() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: ReplaceServicesInput & { id: string }) =>
      incidentsApi.replaceServices(id, input),
    onSuccess: (detail) => applyIncidentUpdate(queryClient, detail),
  });
}

/** IC or Responder edits title and / or summary (UC-5). */
export function useUpdateIncident() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateIncidentInput & { id: string }) => incidentsApi.update(id, input),
    onSuccess: (detail) => applyIncidentUpdate(queryClient, detail),
  });
}
