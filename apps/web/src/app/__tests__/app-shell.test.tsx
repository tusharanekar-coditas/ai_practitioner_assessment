import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { errorResponse, makeUser, mockApi } from '@/test/mock-api';
import { renderApp } from '@/test/render';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() }, Toaster: () => null }));

describe('app shell', () => {
  it('TC-2.4-01 the Users nav link shows for an Admin', async () => {
    mockApi({ 'GET /auth/me': () => ({ body: makeUser({ appRole: 'ADMIN' }) }) });
    renderApp('/');
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Users' })).toHaveAttribute('href', '/admin/users');
  });

  it('TC-2.4-01 the Users nav link does not show for a Member', async () => {
    mockApi({ 'GET /auth/me': () => ({ body: makeUser({ appRole: 'MEMBER' }) }) });
    renderApp('/');
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByRole('link', { name: 'Users' })).not.toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Dashboard' })).toBeInTheDocument();
  });

  it('TC-2.4-02 the user menu shows name and role badge, with Change password and Log out', async () => {
    const user = userEvent.setup();
    mockApi({ 'GET /auth/me': () => ({ body: makeUser({ name: 'Alice Admin', appRole: 'ADMIN' }) }) });
    renderApp('/');

    const trigger = await screen.findByRole('button', { name: /User menu for Alice Admin/ });
    expect(trigger).toHaveTextContent('Alice Admin');
    expect(trigger).toHaveTextContent('Admin');

    await user.click(trigger);
    expect(await screen.findByRole('menuitem', { name: 'Change password' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Log out' })).toBeInTheDocument();
  });

  it('a Member sees the Member badge', async () => {
    mockApi({ 'GET /auth/me': () => ({ body: makeUser({ name: 'Bob Member', appRole: 'MEMBER' }) }) });
    renderApp('/');
    const trigger = await screen.findByRole('button', { name: /User menu for Bob Member/ });
    expect(trigger).toHaveTextContent('Member');
  });

  it('Change password opens /account/password', async () => {
    const user = userEvent.setup();
    mockApi({ 'GET /auth/me': () => ({ body: makeUser() }) });
    const { getUrl } = renderApp('/');
    await user.click(await screen.findByRole('button', { name: /User menu/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Change password' }));
    expect(await screen.findByRole('heading', { name: 'Change password' })).toBeInTheDocument();
    expect(getUrl()).toBe('/account/password');
  });

  it('TC-2.4-03 Log out calls logout and lands on /login', async () => {
    const user = userEvent.setup();
    let loggedIn = true;
    const server = mockApi({
      'GET /auth/me': () => (loggedIn ? { body: makeUser() } : errorResponse(401, 'UNAUTHENTICATED')),
      'POST /auth/logout': () => {
        loggedIn = false;
        return { status: 204 };
      },
    });
    const { getUrl } = renderApp('/');

    await user.click(await screen.findByRole('button', { name: /User menu/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Log out' }));

    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
    expect(getUrl()).toBe('/login');
    expect(server.callsTo('POST', '/auth/logout')).toHaveLength(1);
  });

  it('shows no nav and no user menu while a password change is forced', async () => {
    mockApi({ 'GET /auth/me': () => ({ body: makeUser({ mustChangePassword: true, appRole: 'ADMIN' }) }) });
    renderApp('/account/password');
    await screen.findByRole('heading', { name: 'Change password' });
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /User menu/ })).not.toBeInTheDocument();
  });
});
