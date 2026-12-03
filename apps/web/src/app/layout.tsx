import { Link, NavLink, Outlet } from 'react-router-dom';
import { UserMenu } from '@/components/UserMenu';
import { useMe } from '@/features/auth/hooks/useMe';
import { cn } from '@/lib/utils';

function NavItem({ to, children }: { to: string; children: string }) {
  return (
    <NavLink
      to={to}
      end={to === '/'}
      className={({ isActive }) =>
        cn(
          'rounded-md px-3 py-1.5 text-sm font-medium transition-colors hover:bg-accent',
          isActive ? 'bg-accent text-accent-foreground' : 'text-muted-foreground',
        )
      }
    >
      {children}
    </NavLink>
  );
}

/**
 * App shell (spec section 8): top bar with the app name, nav ("Users" for Admins only) and the user menu.
 * While a password change is forced there is no nav and no menu, so the user can only use the form.
 * The bar wraps on narrow (tablet) widths.
 */
export function Layout() {
  const me = useMe();
  const user = me.data;
  const forced = user?.mustChangePassword === true;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b">
        <div className="mx-auto flex min-h-14 max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2">
          <Link to="/" className="font-semibold">
            Incident Management
          </Link>
          {user && !forced && (
            <nav aria-label="Main" className="flex items-center gap-1">
              <NavItem to="/">Dashboard</NavItem>
              <NavItem to="/incidents">Incidents</NavItem>
              <NavItem to="/my-actions">My actions</NavItem>
              {user.appRole === 'ADMIN' && <NavItem to="/admin/services">Services</NavItem>}
              {user.appRole === 'ADMIN' && <NavItem to="/admin/users">Users</NavItem>}
            </nav>
          )}
          {user && !forced && (
            <div className="ml-auto">
              <UserMenu user={user} />
            </div>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">
        <Outlet />
      </main>
    </div>
  );
}
