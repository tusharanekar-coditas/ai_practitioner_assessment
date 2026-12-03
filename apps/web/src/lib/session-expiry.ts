import type { QueryClient } from '@tanstack/react-query';
import { setUnauthorizedHandler } from './api';

export interface SessionExpiryOptions {
  queryClient: QueryClient;
  navigate: (to: string) => void;
  /** Where the user is now (for the `next` parameter). */
  getLocation: () => { pathname: string; search: string };
}

// These two answer 401 in normal operation: the login form shows its own error, and the route guard
// turns a failed `me` query into a redirect. Handling them here too would loop.
const OWN_HANDLING = new Set(['/auth/login', '/auth/me']);

/**
 * Any other `401` (session expired, user deactivated) clears the query cache and sends the user to
 * `/login?next=<where they were>` (UC-3). Returns a function that removes the handler.
 */
export function installUnauthorizedRedirect({ queryClient, navigate, getLocation }: SessionExpiryOptions) {
  setUnauthorizedHandler(({ path }) => {
    if (OWN_HANDLING.has(path)) return;
    const { pathname, search } = getLocation();
    if (pathname === '/login') return;
    queryClient.clear();
    navigate(`/login?next=${encodeURIComponent(`${pathname}${search}`)}`);
  });
  return () => setUnauthorizedHandler(undefined);
}
