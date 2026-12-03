import type { ChangePasswordInput, UserDetail } from '@im/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ME_KEY } from './useMe';

/** `POST /auth/change-password`. On success `mustChangePassword` is cleared in the cached user. */
export function useChangePassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ChangePasswordInput) => api.post<void>('/auth/change-password', input),
    onSuccess: () => {
      queryClient.setQueryData<UserDetail>(ME_KEY, (me) => (me ? { ...me, mustChangePassword: false } : me));
      void queryClient.invalidateQueries({ queryKey: ME_KEY });
    },
  });
}
