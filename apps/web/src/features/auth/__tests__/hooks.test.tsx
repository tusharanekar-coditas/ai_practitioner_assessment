import { useQueryClient } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { api } from '@/lib/api';
import { renderApp } from '@/test/render';
import { errorResponse, makeUser, mockApi } from '@/test/mock-api';
import { ME_KEY, useMe } from '../hooks/useMe';
import { useChangePassword } from '../hooks/useChangePassword';
import { useLogin } from '../hooks/useLogin';
import { useLogout } from '../hooks/useLogout';

function MeProbe() {
  const me = useMe();
  if (me.isPending) return <p>loading</p>;
  if (me.isError) return <p>error {me.error.message}</p>;
  return <p>me: {me.data.name}</p>;
}

function Harness() {
  const logout = useLogout();
  const login = useLogin();
  const change = useChangePassword();
  const queryClient = useQueryClient();
  return (
    <div>
      <MeProbe />
      <button onClick={() => logout.mutate()}>logout</button>
      <button onClick={() => login.mutate({ email: 'a@b.test', password: 'pw' })}>login</button>
      <button onClick={() => change.mutate({ currentPassword: 'old-password', newPassword: 'new-password' })}>
        change
      </button>
      <button onClick={() => void api.get('/anything').catch(() => undefined)}>call</button>
      <p>cached: {queryClient.getQueryCache().getAll().length}</p>
    </div>
  );
}

const routes = [
  { path: '/', element: <Harness /> },
  { path: '/admin/users', element: <Harness /> },
  { path: '/login', element: <p>LOGIN PAGE</p> },
];

describe('auth hooks', () => {
  it('TC-2.1-01 useMe returns the user from GET /auth/me', async () => {
    mockApi({ 'GET /auth/me': () => ({ body: makeUser({ name: 'Alice' }) }) });
    renderApp('/', { routes });
    expect(await screen.findByText('me: Alice')).toBeInTheDocument();
  });

  it('useMe exposes a 401 as an error', async () => {
    mockApi({ 'GET /auth/me': () => errorResponse(401, 'UNAUTHENTICATED', 'Authentication required') });
    renderApp('/', { routes });
    expect(await screen.findByText('error Authentication required')).toBeInTheDocument();
    // `me` answers 401 in normal operation: no global redirect for it.
    expect(screen.queryByText('LOGIN PAGE')).not.toBeInTheDocument();
  });

  it('TC-2.1-02 any other 401 clears the query cache and goes to /login with next', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /auth/me': () => ({ body: makeUser() }),
      'GET /anything': () => errorResponse(401, 'UNAUTHENTICATED'),
    });
    const { getUrl, queryClient } = renderApp('/admin/users', { routes });
    await screen.findByText('me: Test User');
    expect(queryClient.getQueryData(ME_KEY)).toBeDefined();

    await user.click(screen.getByText('call'));

    expect(await screen.findByText('LOGIN PAGE')).toBeInTheDocument();
    expect(getUrl()).toBe('/login?next=%2Fadmin%2Fusers');
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it('TC-2.1-03 useLogout clears the cache and navigates to /login', async () => {
    const user = userEvent.setup();
    const server = mockApi({
      'GET /auth/me': () => ({ body: makeUser() }),
      'POST /auth/logout': () => ({ status: 204 }),
    });
    const { getUrl, queryClient } = renderApp('/', { routes });
    await screen.findByText('me: Test User');

    await user.click(screen.getByText('logout'));

    expect(await screen.findByText('LOGIN PAGE')).toBeInTheDocument();
    expect(getUrl()).toBe('/login');
    expect(server.callsTo('POST', '/auth/logout')).toHaveLength(1);
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it('useLogout still goes to /login when the request fails', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /auth/me': () => ({ body: makeUser() }),
      'POST /auth/logout': () => errorResponse(500, 'INTERNAL_ERROR'),
    });
    renderApp('/', { routes });
    await screen.findByText('me: Test User');
    await user.click(screen.getByText('logout'));
    expect(await screen.findByText('LOGIN PAGE')).toBeInTheDocument();
  });

  it('useLogin puts the returned user in the auth cache', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /auth/me': () => errorResponse(401, 'UNAUTHENTICATED'),
      'POST /auth/login': () => ({ body: makeUser({ name: 'Logged In' }) }),
    });
    const { queryClient } = renderApp('/', { routes });
    await screen.findByText(/^error/);

    await user.click(screen.getByText('login'));

    await waitFor(() => expect(queryClient.getQueryData(ME_KEY)).toMatchObject({ name: 'Logged In' }));
  });

  it('useChangePassword clears mustChangePassword in the cached user', async () => {
    const user = userEvent.setup();
    let mustChange = true;
    mockApi({
      'GET /auth/me': () => ({ body: makeUser({ mustChangePassword: mustChange }) }),
      'POST /auth/change-password': () => {
        mustChange = false;
        return { status: 204 };
      },
    });
    const { queryClient } = renderApp('/', { routes });
    await screen.findByText('me: Test User');
    expect(queryClient.getQueryData(ME_KEY)).toMatchObject({ mustChangePassword: true });

    await user.click(screen.getByText('change'));

    await waitFor(() =>
      expect(queryClient.getQueryData(ME_KEY)).toMatchObject({ mustChangePassword: false }),
    );
  });
});
