import { QueryClient } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { useEffect } from 'react';
import {
  MemoryRouter,
  useLocation,
  useNavigate,
  useRoutes,
  type Location,
  type NavigateFunction,
  type RouteObject,
} from 'react-router-dom';
import { Providers } from '@/app/providers';
import { routes as appRoutes } from '@/app/router';
import { installUnauthorizedRedirect } from '@/lib/session-expiry';

/** Fresh query client for a test: no retries, no caching between tests. */
export function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity, staleTime: 0 },
      mutations: { retry: false },
    },
  });
}

interface RouterHandle {
  navigate: NavigateFunction;
  location: Location;
}

function Routes({ routes, onRouter }: { routes: RouteObject[]; onRouter: (handle: RouterHandle) => void }) {
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    onRouter({ navigate, location });
  });
  return useRoutes(routes);
}

/**
 * Renders the route table (default: the real app routes) at `route`, with the 401 redirect installed.
 * Uses `MemoryRouter` + `useRoutes`: jsdom's `AbortSignal` is not accepted by Node's `Request`, which the
 * data-router `navigate()` creates. The production app uses `createBrowserRouter` with the same routes.
 */
export function renderApp(route = '/', options: { routes?: RouteObject[]; queryClient?: QueryClient } = {}) {
  const queryClient = options.queryClient ?? createTestQueryClient();
  let handle: RouterHandle | undefined;
  const onRouter = (h: RouterHandle) => {
    handle = h;
  };

  const uninstall = installUnauthorizedRedirect({
    queryClient,
    navigate: (to) => handle?.navigate(to, { replace: true }),
    getLocation: () => handle?.location ?? { pathname: '/', search: '' },
  });

  const utils = render(
    <Providers queryClient={queryClient}>
      <MemoryRouter initialEntries={[route]}>
        <Routes routes={options.routes ?? appRoutes} onRouter={onRouter} />
      </MemoryRouter>
    </Providers>,
  );

  return {
    ...utils,
    queryClient,
    /** Current `pathname + search`. */
    getUrl: () => `${handle?.location.pathname ?? ''}${handle?.location.search ?? ''}`,
    unmount: () => {
      uninstall();
      utils.unmount();
    },
  };
}
