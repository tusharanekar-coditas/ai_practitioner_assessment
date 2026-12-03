import { Outlet } from 'react-router-dom';

/** Page frame. The top bar, nav and user menu arrive with the auth app shell (T-2.4). */
export function Layout() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b">
        <div className="mx-auto flex h-14 max-w-6xl items-center px-4">
          <span className="font-semibold">Incident Management</span>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">
        <Outlet />
      </main>
    </div>
  );
}
