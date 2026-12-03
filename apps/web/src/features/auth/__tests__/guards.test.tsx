import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { errorResponse, makeUser, mockApi } from '@/test/mock-api';
import { renderApp } from '@/test/render';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() }, Toaster: () => null }));

describe('route guards', () => {
  it('TC-2.3-01 a logged-out user opening /admin/users is sent to /login?next=', async () => {
    mockApi({ 'GET /auth/me': () => errorResponse(401, 'UNAUTHENTICATED') });
    const { getUrl } = renderApp('/admin/users');

    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
    expect(getUrl()).toBe('/login?next=%2Fadmin%2Fusers');
  });

  it('TC-2.3-02 a user who must change the password is redirected from / to /account/password', async () => {
    mockApi({ 'GET /auth/me': () => ({ body: makeUser({ mustChangePassword: true }) }) });
    const { getUrl } = renderApp('/');

    expect(await screen.findByRole('heading', { name: 'Change password' })).toBeInTheDocument();
    expect(getUrl()).toBe('/account/password');
  });

  it('a user who must change the password cannot open /admin/users either', async () => {
    mockApi({ 'GET /auth/me': () => ({ body: makeUser({ mustChangePassword: true, appRole: 'ADMIN' }) }) });
    const { getUrl } = renderApp('/admin/users');
    expect(await screen.findByRole('heading', { name: 'Change password' })).toBeInTheDocument();
    expect(getUrl()).toBe('/account/password');
  });

  it('TC-2.3-03 the forced change-password page has only the form and a logout button', async () => {
    mockApi({ 'GET /auth/me': () => ({ body: makeUser({ mustChangePassword: true, appRole: 'ADMIN' }) }) });
    renderApp('/account/password');

    expect(await screen.findByLabelText('Current password')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Log out' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Users' })).not.toBeInTheDocument();
  });

  it('TC-2.3-04 a Member opening /admin/users sees the Not allowed page', async () => {
    mockApi({ 'GET /auth/me': () => ({ body: makeUser({ appRole: 'MEMBER' }) }) });
    renderApp('/admin/users');
    expect(await screen.findByRole('heading', { name: 'Not allowed' })).toBeInTheDocument();
  });

  it('an Admin opening /admin/users gets the page', async () => {
    mockApi({ 'GET /auth/me': () => ({ body: makeUser({ appRole: 'ADMIN' }) }) });
    renderApp('/admin/users');
    expect(await screen.findByRole('heading', { name: 'Users' })).toBeInTheDocument();
  });

  it('a logged-in user sees the home page at /', async () => {
    mockApi({ 'GET /auth/me': () => ({ body: makeUser() }) });
    renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Incident Management' })).toBeInTheDocument();
  });

  it('an unknown route shows a not-found page for a logged-in user', async () => {
    mockApi({ 'GET /auth/me': () => ({ body: makeUser() }) });
    renderApp('/no/such/page');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });

  it('a server failure on /auth/me shows a retry option, not a redirect', async () => {
    mockApi({ 'GET /auth/me': () => errorResponse(500, 'INTERNAL_ERROR') });
    const { getUrl } = renderApp('/');
    expect(await screen.findByText(/Could not load your account/)).toBeInTheDocument();
    await waitFor(() => expect(getUrl()).toBe('/'));
  });
});
