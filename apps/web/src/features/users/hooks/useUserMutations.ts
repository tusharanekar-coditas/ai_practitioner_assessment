import type { CreateUserInput, UpdateUserInput, UserDetail } from '@im/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** Admin actions on users (UC-6 to UC-9). Each one refreshes every cached user list when it succeeds. */
export function useUserMutations() {
  const queryClient = useQueryClient();
  // Returned so a mutation stays pending until the refreshed list is in.
  const refreshUsers = () => queryClient.invalidateQueries({ queryKey: ['users'] });

  const create = useMutation({
    mutationFn: (input: CreateUserInput) => api.post<UserDetail>('/users', input),
    onSuccess: refreshUsers,
  });

  const update = useMutation({
    mutationFn: ({ id, ...input }: UpdateUserInput & { id: string }) =>
      api.patch<UserDetail>(`/users/${id}`, input),
    onSuccess: refreshUsers,
  });

  const deactivate = useMutation({
    mutationFn: ({ id }: { id: string }) => api.post<UserDetail>(`/users/${id}/deactivate`),
    onSuccess: refreshUsers,
  });

  const reactivate = useMutation({
    mutationFn: ({ id }: { id: string }) => api.post<UserDetail>(`/users/${id}/reactivate`),
    onSuccess: refreshUsers,
  });

  const resetPassword = useMutation({
    mutationFn: ({ id, temporaryPassword }: { id: string; temporaryPassword: string }) =>
      api.post<void>(`/users/${id}/reset-password`, { temporaryPassword }),
    onSuccess: refreshUsers,
  });

  return { create, update, deactivate, reactivate, resetPassword };
}
