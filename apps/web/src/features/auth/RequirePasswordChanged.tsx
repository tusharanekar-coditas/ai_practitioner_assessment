import { Navigate, Outlet } from 'react-router-dom';
import { useMe } from './hooks/useMe';

/** Route guard: while `mustChangePassword` is true the only page available is `/account/password` (AU-R6). */
export function RequirePasswordChanged() {
  const me = useMe();
  if (me.data?.mustChangePassword) return <Navigate to="/account/password" replace />;
  return <Outlet />;
}
