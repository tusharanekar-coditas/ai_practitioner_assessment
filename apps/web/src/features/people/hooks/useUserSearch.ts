import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { peopleApi } from '../api';

/** User picker lookup for the add and reassign dialogs. Query key `['users', q]` (contract C6). */
export function useUserSearch(q: string) {
  const term = q.trim();
  return useQuery({
    queryKey: ['users', term] as const,
    queryFn: ({ signal }) => peopleApi.searchUsers(term, signal),
    select: (page) => page.items,
    placeholderData: keepPreviousData,
  });
}
