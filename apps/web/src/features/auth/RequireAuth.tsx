import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api';
import { useMe } from './hooks/useMe';

/** Page-level loading state shared by the guards. */
export function PageLoading() {
  return (
    <div role="status" className="flex min-h-[50vh] items-center justify-center text-muted-foreground">
      Loading…
    </div>
  );
}

/**
 * Route guard: needs a logged-in user (AUTH-3). Logged-out users go to `/login?next=<path>`. The server
 * remains the authority; this only saves the user a failed round trip.
 */
export function RequireAuth() {
  const me = useMe();
  const location = useLocation();

  if (me.isPending) return <PageLoading />;

  if (me.isError) {
    if (me.error instanceof ApiError && me.error.status === 401) {
      const next = encodeURIComponent(`${location.pathname}${location.search}`);
      return <Navigate to={`/login?next=${next}`} replace />;
    }
    return (
      <div role="alert" className="flex min-h-[50vh] flex-col items-center justify-center gap-3">
        <p>Could not load your account. Check your connection and try again.</p>
        <Button variant="outline" onClick={() => void me.refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  return <Outlet />;
}
