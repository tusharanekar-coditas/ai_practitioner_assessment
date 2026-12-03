import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { Providers } from './app/providers';
import { createAppRouter } from './app/router';
import './index.css';
import { createQueryClient } from './lib/query-client';
import { installUnauthorizedRedirect } from './lib/session-expiry';

const queryClient = createQueryClient();
const router = createAppRouter();

// Any 401 clears the cache and sends the user to /login (UC-3).
installUnauthorizedRedirect({
  queryClient,
  navigate: (to) => void router.navigate(to, { replace: true }),
  getLocation: () => router.state.location,
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Providers queryClient={queryClient}>
      <RouterProvider router={router} />
    </Providers>
  </StrictMode>,
);
