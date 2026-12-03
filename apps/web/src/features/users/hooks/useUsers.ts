import type { AppRole, Paginated, UserDetail } from '@im/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface UsersFilters {
  q: string;
  isActive: boolean | undefined;
  appRole: AppRole | undefined;
  page: number;
  pageSize: number;
}

/** Query string for `GET /users`. Empty filters are left out. */
export function usersQueryString(filters: UsersFilters): string {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set('q', filters.q.trim());
  if (filters.isActive !== undefined) params.set('isActive', String(filters.isActive));
  if (filters.appRole) params.set('appRole', filters.appRole);
  params.set('page', String(filters.page));
  params.set('pageSize', String(filters.pageSize));
  return params.toString();
}

/** Admin user list (UC-10). Query key `['users', filters]` (CONTEXT.md section 10 C6). */
export function useUsers(filters: UsersFilters) {
  return useQuery({
    queryKey: ['users', filters],
    queryFn: ({ signal }) => api.get<Paginated<UserDetail>>(`/users?${usersQueryString(filters)}`, signal),
    placeholderData: keepPreviousData,
  });
}
