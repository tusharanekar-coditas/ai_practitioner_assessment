import { createBrowserRouter, type RouteObject } from 'react-router-dom';
import { ChangePasswordPage } from '@/features/auth/ChangePasswordPage';
import { LoginPage } from '@/features/auth/LoginPage';
import { RequireAdmin } from '@/features/auth/RequireAdmin';
import { RequireAuth } from '@/features/auth/RequireAuth';
import { RequirePasswordChanged } from '@/features/auth/RequirePasswordChanged';
import { DashboardPage } from '@/features/incidents/DashboardPage';
import { DeclareIncidentPage } from '@/features/incidents/DeclareIncidentPage';
import { IncidentDetailPage } from '@/features/incidents/detail/IncidentDetailPage';
import { IncidentListPage } from '@/features/incidents/IncidentListPage';
// Importing a feature registers its panel in its slot of the incident page.
import '@/features/actions';
import { MyActionsPage } from '@/features/actions/MyActionsPage';
import '@/features/people';
import { ServicesAdminPage } from '@/features/services/ServicesAdminPage';
import { UsersAdminPage } from '@/features/users/UsersAdminPage';

import { Layout } from './layout';
import { NotFoundPage } from './not-found-page';

/**
 * Route table (plan section 5.1). Tests render it with a memory router.
 *
 * - `/login`: public.
 * - everything else: `RequireAuth`, inside the app shell.
 * - `/account/password`: reachable while a password change is forced.
 * - the rest: `RequirePasswordChanged`; `/admin/users` also `RequireAdmin`.
 */
export const routes: RouteObject[] = [
  { path: '/login', element: <LoginPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <Layout />,
        children: [
          { path: '/account/password', element: <ChangePasswordPage /> },
          {
            element: <RequirePasswordChanged />,
            children: [
              { path: '/', element: <DashboardPage /> },
              { path: '/incidents', element: <IncidentListPage /> },
              { path: '/incidents/new', element: <DeclareIncidentPage /> },
              { path: '/incidents/:number', element: <IncidentDetailPage /> },
              { path: '/my-actions', element: <MyActionsPage /> },
              {
                path: '/admin/services',
                element: <RequireAdmin />,
                children: [{ index: true, element: <ServicesAdminPage /> }],
              },
              {
                path: '/admin/users',
                element: <RequireAdmin />,
                children: [{ index: true, element: <UsersAdminPage /> }],
              },
              { path: '*', element: <NotFoundPage /> },
            ],
          },
        ],
      },
    ],
  },
];

export function createAppRouter() {
  return createBrowserRouter(routes);
}
