import type { LoginInput, UserDetail } from '@im/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ME_KEY } from './useMe';

/** `POST /auth/login`. On success the user is put in the `['auth','me']` cache. */
export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: LoginInput) => api.post<UserDetail>('/auth/login', input),
    onSuccess: (user) => {
      queryClient.setQueryData(ME_KEY, user);
    },
  });
}
