import type { UserDetail } from '@im/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** TanStack Query key for the logged-in user (CONTEXT.md section 10 C6). */
export const ME_KEY = ['auth', 'me'] as const;

/** The logged-in user from `GET /auth/me`. A 401 error means "not logged in". */
export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: ({ signal }) => api.get<UserDetail>('/auth/me', signal),
    retry: false,
    staleTime: 60_000,
  });
}
