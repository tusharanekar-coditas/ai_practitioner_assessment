import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { describe, expect, it, vi } from 'vitest';
import { errorResponse, makeUser, mockApi } from '@/test/mock-api';
import { renderApp } from '@/test/render';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() }, Toaster: () => null }));

async function fill(current: string, next: string, confirm: string) {
  const user = userEvent.setup();
  await screen.findByLabelText('Current password');
  if (current) await user.type(screen.getByLabelText('Current password'), current);
  if (next) await user.type(screen.getByLabelText('New password'), next);
  if (confirm) await user.type(screen.getByLabelText('Confirm new password'), confirm);
  await user.click(screen.getByRole('button', { name: 'Change password' }));
}

const me = () => ({ body: makeUser() });

describe('ChangePasswordPage', () => {
  it('TC-2.3-05 success shows a toast and goes to /', async () => {
    const server = mockApi({
      'GET /auth/me': me,
      'POST /auth/change-password': () => ({ status: 204 }),
    });
    const { getUrl } = renderApp('/account/password');

    await fill('old-password-1', 'new-password-1', 'new-password-1');

    expect(await screen.findByRole('heading', { name: 'Incident Management' })).toBeInTheDocument();
    expect(getUrl()).toBe('/');
    expect(toast.success).toHaveBeenCalledWith('Password changed');
    expect(server.callsTo('POST', '/auth/change-password')[0]?.body).toEqual({
      currentPassword: 'old-password-1',
      newPassword: 'new-password-1',
    });
  });

  it('a forced change ends on the home page, not back on the form', async () => {
    let mustChange = true;
    mockApi({
      'GET /auth/me': () => ({ body: makeUser({ mustChangePassword: mustChange }) }),
      'POST /auth/change-password': () => {
        mustChange = false;
        return { status: 204 };
      },
    });
    const { getUrl } = renderApp('/account/password');
    await fill('temp-password-1', 'new-password-1', 'new-password-1');
    expect(await screen.findByRole('heading', { name: 'Incident Management' })).toBeInTheDocument();
    expect(getUrl()).toBe('/');
  });

  it('TC-2.3-06 INVALID_CURRENT_PASSWORD is shown on the current-password field', async () => {
    mockApi({
      'GET /auth/me': me,
      'POST /auth/change-password': () =>
        errorResponse(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect'),
    });
    const { getUrl } = renderApp('/account/password');

    await fill('wrong-password', 'new-password-1', 'new-password-1');

    expect(await screen.findByText('Current password is incorrect')).toBeInTheDocument();
    expect(screen.getByLabelText('Current password')).toHaveAttribute('aria-invalid', 'true');
    expect(getUrl()).toBe('/account/password');
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('TC-2.3-07 different new and confirm passwords: client error, no request', async () => {
    const server = mockApi({ 'GET /auth/me': me });
    renderApp('/account/password');

    await fill('old-password-1', 'new-password-1', 'new-password-2');

    expect(await screen.findByText('Passwords do not match')).toBeInTheDocument();
    expect(server.callsTo('POST', '/auth/change-password')).toHaveLength(0);
  });

  it('TC-2.3-08 a 7-character new password: client error from the shared schema, no request', async () => {
    const server = mockApi({ 'GET /auth/me': me });
    renderApp('/account/password');

    await fill('old-password-1', 'short77', 'short77');

    expect(await screen.findByText('Password must be at least 8 characters')).toBeInTheDocument();
    expect(server.callsTo('POST', '/auth/change-password')).toHaveLength(0);
  });

  it('a new password equal to the current one: client error, no request', async () => {
    const server = mockApi({ 'GET /auth/me': me });
    renderApp('/account/password');

    await fill('same-password-1', 'same-password-1', 'same-password-1');

    expect(
      await screen.findByText('New password must be different from the current one'),
    ).toBeInTheDocument();
    expect(server.callsTo('POST', '/auth/change-password')).toHaveLength(0);
  });

  it('an unexpected server error shows a generic alert', async () => {
    mockApi({
      'GET /auth/me': me,
      'POST /auth/change-password': () => errorResponse(500, 'INTERNAL_ERROR'),
    });
    renderApp('/account/password');
    await fill('old-password-1', 'new-password-1', 'new-password-1');
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
  });

  it('in forced mode the logout button logs out and goes to /login', async () => {
    const user = userEvent.setup();
    let loggedIn = true;
    mockApi({
      'GET /auth/me': () =>
        loggedIn ? { body: makeUser({ mustChangePassword: true }) } : errorResponse(401, 'UNAUTHENTICATED'),
      'POST /auth/logout': () => {
        loggedIn = false;
        return { status: 204 };
      },
    });
    const { getUrl } = renderApp('/account/password');
    await user.click(await screen.findByRole('button', { name: 'Log out' }));
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
    expect(getUrl()).toBe('/login');
  });
});
