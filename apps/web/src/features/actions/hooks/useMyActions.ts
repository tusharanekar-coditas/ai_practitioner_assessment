import { useQuery } from '@tanstack/react-query';
import type { MyActionFilters } from '../api';
import { actionsApi } from '../api';

/** TanStack Query keys of the My actions page (contract C6). */
export const myActionKeys = {
  /** Prefix: every filter combination. */
  all: () => ['actions', 'mine'] as const,
  list: (filters: MyActionFilters) => ['actions', 'mine', filters] as const,
};

/**
 * The actions the viewer owns across incidents (UC-6). My actions is not live (spec section 12): it refetches on
 * window focus and on navigation.
 */
export function useMyActions(filters: MyActionFilters) {
  return useQuery({
    queryKey: myActionKeys.list(filters),
    queryFn: ({ signal }) => actionsApi.listMine(filters, signal),
    refetchOnWindowFocus: true,
    select: (page) => page.items,
  });
}
