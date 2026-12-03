import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { errorResponse, makeUser, mockApi } from '@/test/mock-api';
import { renderApp } from '@/test/render';
import { LoginPage } from '../LoginPage';

const routes = [
  { path: '/login', element: <LoginPage /> },
  { path: '/', element: <p>HOME</p> },
  { path: '/admin/users', element: <p>USERS ADMIN</p> },
  { path: '/account/password', element: <p>CHANGE PASSWORD</p> },
];

async function fillAndSubmit(email = 'alice@example.test', password = 'secret-pass') {
  const user = userEvent.setup();
  if (email) await user.type(screen.getByLabelText('Email'), email);
  if (password) await user.type(screen.getByLabelText('Password'), password);
  await user.click(screen.getByRole('button', { name: 'Log in' }));
}

const loggedOut = () => errorResponse(401, 'UNAUTHENTICATED');

describe('LoginPage', () => {
  it('TC-2.2-01 a valid submit logs in and goes to ?next', async () => {
    const server = mockApi({
      'GET /auth/me': loggedOut,
      'POST /auth/login': () => ({ body: makeUser() }),
    });
    const { getUrl } = renderApp('/login?next=/admin/users', { routes });

    await fillAndSubmit();

    expect(await screen.findByText('USERS ADMIN')).toBeInTheDocument();
    expect(getUrl()).toBe('/admin/users');
    expect(server.callsTo('POST', '/auth/login')[0]?.body).toEqual({
      email: 'alice@example.test',
      password: 'secret-pass',
    });
  });

  it('TC-2.2-02 a valid submit without next goes to /', async () => {
    mockApi({ 'GET /auth/me': loggedOut, 'POST /auth/login': () => ({ body: makeUser() }) });
    renderApp('/login', { routes });
    await fillAndSubmit();
    expect(await screen.findByText('HOME')).toBeInTheDocument();
  });

  it('ignores a next that points off-site', async () => {
    mockApi({ 'GET /auth/me': loggedOut, 'POST /auth/login': () => ({ body: makeUser() }) });
    renderApp('/login?next=//evil.test/path', { routes });
    await fillAndSubmit();
    expect(await screen.findByText('HOME')).toBeInTheDocument();
  });

  it('TC-2.2-03 shows one generic message for invalid credentials', async () => {
    mockApi({
      'GET /auth/me': loggedOut,
      'POST /auth/login': () => errorResponse(401, 'INVALID_CREDENTIALS', 'Invalid email or password'),
    });
    renderApp('/login', { routes });
    await fillAndSubmit();
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password.');
    expect(screen.getByRole('alert').textContent).not.toMatch(/unknown|not found|incorrect password/i);
  });

  it('TC-2.2-04 shows the lock message with the minutes from Retry-After', async () => {
    mockApi({
      'GET /auth/me': loggedOut,
      'POST /auth/login': () =>
        errorResponse(429, 'TOO_MANY_ATTEMPTS', 'Too many failed attempts', {}, { 'Retry-After': '600' }),
    });
    renderApp('/login', { routes });
    await fillAndSubmit();
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts. Try again in 10 minutes.');
  });

  it('rounds the lock time up to whole minutes', async () => {
    mockApi({
      'GET /auth/me': loggedOut,
      'POST /auth/login': () =>
        errorResponse(429, 'TOO_MANY_ATTEMPTS', 'Too many', {}, { 'Retry-After': '61' }),
    });
    renderApp('/login', { routes });
    await fillAndSubmit();
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again in 2 minutes.');
  });

  it('TC-2.2-05 an empty email shows a field error and sends no request', async () => {
    const server = mockApi({ 'GET /auth/me': loggedOut });
    renderApp('/login', { routes });
    await fillAndSubmit('', 'secret-pass');
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(server.callsTo('POST', '/auth/login')).toHaveLength(0);
  });

  it('an empty password shows a field error and sends no request', async () => {
    const server = mockApi({ 'GET /auth/me': loggedOut });
    renderApp('/login', { routes });
    await fillAndSubmit('alice@example.test', '');
    expect(await screen.findByText('Password is required')).toBeInTheDocument();
    expect(server.callsTo('POST', '/auth/login')).toHaveLength(0);
  });

  it('TC-2.2-06 a user who must change the password is sent to /account/password', async () => {
    mockApi({
      'GET /auth/me': loggedOut,
      'POST /auth/login': () => ({ body: makeUser({ mustChangePassword: true }) }),
    });
    renderApp('/login?next=/admin/users', { routes });
    await fillAndSubmit();
    expect(await screen.findByText('CHANGE PASSWORD')).toBeInTheDocument();
  });

  it('TC-2.2-07 an already logged-in user is redirected from /login to /', async () => {
    mockApi({ 'GET /auth/me': () => ({ body: makeUser() }) });
    renderApp('/login', { routes });
    expect(await screen.findByText('HOME')).toBeInTheDocument();
  });

  it('shows a generic message for an unexpected server error', async () => {
    mockApi({ 'GET /auth/me': loggedOut, 'POST /auth/login': () => errorResponse(500, 'INTERNAL_ERROR') });
    renderApp('/login', { routes });
    await fillAndSubmit();
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
  });
});
