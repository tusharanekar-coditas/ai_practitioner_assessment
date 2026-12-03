import { Outlet } from 'react-router-dom';
import { useMe } from './hooks/useMe';

export function NotAllowedPage() {
  return (
    <section role="alert">
      <h1 className="text-2xl font-semibold">Not allowed</h1>
      <p className="mt-2 text-muted-foreground">You do not have permission to view this page.</p>
    </section>
  );
}

/** Route guard: Admins only (AU-R9). The server enforces this too; this just shows a clear page. */
export function RequireAdmin() {
  const me = useMe();
  if (me.data?.appRole !== 'ADMIN') return <NotAllowedPage />;
  return <Outlet />;
}
