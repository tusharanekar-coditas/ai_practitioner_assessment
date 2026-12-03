import { createBrowserRouter, type RouteObject } from 'react-router-dom';
import { HomePage } from './home-page';
import { Layout } from './layout';

/** Route table. Tests build their own memory router from this. */
export const routes: RouteObject[] = [
  {
    element: <Layout />,
    children: [{ path: '/', element: <HomePage /> }],
  },
];

export function createAppRouter() {
  return createBrowserRouter(routes);
}
