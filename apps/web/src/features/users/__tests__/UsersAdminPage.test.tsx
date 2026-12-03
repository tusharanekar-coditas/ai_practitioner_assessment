import type { UserDetail } from '@im/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { describe, expect, it, vi } from 'vitest';
import { errorResponse, makeUser, mockApi, type MockHandler } from '@/test/mock-api';
import { renderApp } from '@/test/render';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() }, Toaster: () => null }));

const ADMIN = makeUser({
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  name: 'Ada Admin',
  email: 'ada@example.test',
  appRole: 'ADMIN',
});
const ADMIN2 = makeUser({
  id: 'aaaaaaaa-0000-4000-8000-000000000002',
  name: 'Bert Admin',
  email: 'bert@example.test',
  appRole: 'ADMIN',
  lastLoginAt: null,
});
const MEMBER = makeUser({
  id: 'aaaaaaaa-0000-4000-8000-000000000003',
  name: 'Cy Member',
  email: 'cy@example.test',
  appRole: 'MEMBER',
});
const INACTIVE = makeUser({
  id: 'aaaaaaaa-0000-4000-8000-000000000004',
  name: 'Dee Gone',
  email: 'dee@example.test',
  appRole: 'MEMBER',
  isActive: false,
  deactivatedAt: '2026-11-20T10:00:00.000Z',
});

/** In-memory stand-in for the users API. `overrides` replace single endpoints to force errors. */
function fakeUsersApi(overrides: Record<string, MockHandler> = {}) {
  const users: UserDetail[] = [ADMIN, ADMIN2, MEMBER, INACTIVE].map((u) => ({ ...u }));
  const find = (id: string) => users.find((u) => u.id === id);

  const handlers: Record<string, MockHandler> = {
    'GET /auth/me': () => ({ body: ADMIN }),
    'GET /users': ({ query }) => {
      const q = (query.get('q') ?? '').toLowerCase();
      const isActive = query.get('isActive');
      const appRole = query.get('appRole');
      const items = users
        .filter((u) => !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q))
        .filter((u) => isActive === null || String(u.isActive) === isActive)
        .filter((u) => !appRole || u.appRole === appRole)
        .sort((a, b) => a.name.localeCompare(b.name));
      return { body: { items, total: items.length, page: 1, pageSize: 20 } };
    },
    'POST /users': ({ body }) => {
      const input = body as { email: string; name: string; appRole: 'ADMIN' | 'MEMBER' };
      if (users.some((u) => u.email === input.email)) return errorResponse(409, 'EMAIL_TAKEN');
      const created = makeUser({
        id: `bbbbbbbb-0000-4000-8000-00000000${String(users.length).padStart(4, '0')}`,
        ...input,
        mustChangePassword: true,
        lastLoginAt: null,
      });
      users.push(created);
      return { status: 201, body: created };
    },
    'PATCH /users/:id': ({ params, body }) => {
      const user = find(params.id!)!;
      Object.assign(user, body);
      return { body: user };
    },
    'POST /users/:id/deactivate': ({ params }) => {
      const user = find(params.id!)!;
      user.isActive = false;
      return { body: user };
    },
    'POST /users/:id/reactivate': ({ params }) => {
      const user = find(params.id!)!;
      user.isActive = true;
      return { body: user };
    },
    'POST /users/:id/reset-password': () => ({ status: 204 }),
    ...overrides,
  };
  return { server: mockApi(handlers), users };
}

const row = (u: UserDetail) => screen.getByTestId(`user-row-${u.id}`);
const openUsersPage = async () => {
  renderApp('/admin/users');
  await screen.findByTestId(`user-row-${ADMIN.id}`);
};

describe('UsersAdminPage', () => {
  it('TC-2.5-01 shows name, email, role, active state and last login', async () => {
    fakeUsersApi();
    await openUsersPage();

    for (const header of ['Name', 'Email', 'Role', 'Active', 'Last login']) {
      expect(screen.getByRole('columnheader', { name: header })).toBeInTheDocument();
    }
    const cy = within(row(MEMBER));
    expect(cy.getByText('Cy Member')).toBeInTheDocument();
    expect(cy.getByText('cy@example.test')).toBeInTheDocument();
    expect(cy.getByText('Member')).toBeInTheDocument();
    expect(cy.getByText('Active')).toBeInTheDocument();
    expect(within(row(ADMIN2)).getByText('Never')).toBeInTheDocument();
    expect(within(row(INACTIVE)).getByText('Inactive')).toBeInTheDocument();
    expect(within(row(ADMIN)).getByText('Admin')).toBeInTheDocument();
  });

  it('TC-2.5-02 search and filters are sent as q, isActive and appRole, and the table updates', async () => {
    const user = userEvent.setup();
    const { server } = fakeUsersApi();
    await openUsersPage();

    await user.type(screen.getByLabelText('Search users'), 'cy');
    await waitFor(() =>
      expect(server.calls.some((c) => c.path === '/users' && c.query.get('q') === 'cy')).toBe(true),
    );
    await waitFor(() => expect(screen.queryByTestId(`user-row-${ADMIN.id}`)).not.toBeInTheDocument());
    expect(screen.getByText('Cy Member')).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Search users'));
    await user.selectOptions(screen.getByLabelText('Status'), 'false');
    await waitFor(() => expect(screen.getByText('Dee Gone')).toBeInTheDocument());
    expect(server.calls.some((c) => c.path === '/users' && c.query.get('isActive') === 'false')).toBe(true);
    expect(screen.queryByText('Cy Member')).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Status'), '');
    await user.selectOptions(screen.getByLabelText('Role'), 'ADMIN');
    await waitFor(() => expect(screen.queryByText('Cy Member')).not.toBeInTheDocument());
    expect(server.calls.some((c) => c.path === '/users' && c.query.get('appRole') === 'ADMIN')).toBe(true);
    expect(screen.getByText('Bert Admin')).toBeInTheDocument();
  });

  it('TC-2.5-03 creating a user closes the dialog, adds the row and tells the Admin to share the password', async () => {
    const user = userEvent.setup();
    const { server } = fakeUsersApi();
    await openUsersPage();

    await user.click(screen.getByRole('button', { name: 'New user' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Email'), 'new@example.test');
    await user.type(within(dialog).getByLabelText('Name'), 'Nina New');
    await user.selectOptions(within(dialog).getByLabelText('Role'), 'MEMBER');
    await user.type(within(dialog).getByLabelText('Temporary password'), 'temp-pass-123');
    await user.click(within(dialog).getByRole('button', { name: 'Create user' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('Nina New')).toBeInTheDocument();
    expect(server.callsTo('POST', '/users')[0]?.body).toEqual({
      email: 'new@example.test',
      name: 'Nina New',
      appRole: 'MEMBER',
      temporaryPassword: 'temp-pass-123',
    });
    expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/temporary password/i));
  });

  it('TC-2.5-04 EMAIL_TAKEN shows an error on the email field and keeps the dialog open', async () => {
    const user = userEvent.setup();
    fakeUsersApi();
    await openUsersPage();

    await user.click(screen.getByRole('button', { name: 'New user' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Email'), 'cy@example.test');
    await user.type(within(dialog).getByLabelText('Name'), 'Copy Cat');
    await user.type(within(dialog).getByLabelText('Temporary password'), 'temp-pass-123');
    await user.click(within(dialog).getByRole('button', { name: 'Create user' }));

    expect(await within(dialog).findByText('A user with this email already exists.')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('the create form validates with the shared schema before sending', async () => {
    const user = userEvent.setup();
    const { server } = fakeUsersApi();
    await openUsersPage();

    await user.click(screen.getByRole('button', { name: 'New user' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Email'), 'not-an-email');
    await user.type(within(dialog).getByLabelText('Temporary password'), 'short');
    await user.click(within(dialog).getByRole('button', { name: 'Create user' }));

    expect(await within(dialog).findByText('Enter a valid email address')).toBeInTheDocument();
    expect(within(dialog).getByText('Name is required')).toBeInTheDocument();
    expect(within(dialog).getByText('Password must be at least 8 characters')).toBeInTheDocument();
    expect(server.callsTo('POST', '/users')).toHaveLength(0);
  });

  it('TC-2.5-05 a LAST_ADMIN error on a role change says at least one active Admin is required', async () => {
    const user = userEvent.setup();
    fakeUsersApi({ 'PATCH /users/:id': () => errorResponse(409, 'LAST_ADMIN') });
    await openUsersPage();

    await user.click(within(row(ADMIN2)).getByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText('Role'), 'MEMBER');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      /at least one active Admin is required/i,
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('editing the name sends only the changed field', async () => {
    const user = userEvent.setup();
    const { server } = fakeUsersApi();
    await openUsersPage();

    await user.click(within(row(MEMBER)).getByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog');
    const name = within(dialog).getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Cyrus Member');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(server.callsTo('PATCH', `/users/${MEMBER.id}`)[0]?.body).toEqual({ name: 'Cyrus Member' });
    expect(await screen.findByText('Cyrus Member')).toBeInTheDocument();
  });

  it('TC-2.5-06 on the Admin’s own row deactivate, reset password and role change are disabled', async () => {
    const user = userEvent.setup();
    fakeUsersApi();
    await openUsersPage();

    const own = within(row(ADMIN));
    expect(own.getByRole('button', { name: 'Deactivate' })).toBeDisabled();
    expect(own.getByRole('button', { name: 'Reset password' })).toBeDisabled();
    expect(own.getByRole('button', { name: 'Edit' })).toBeEnabled();
    // Other rows are enabled.
    expect(within(row(MEMBER)).getByRole('button', { name: 'Deactivate' })).toBeEnabled();

    await user.click(own.getByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Role')).toBeDisabled();
  });

  it('TC-2.5-07 USER_IS_COMMANDER lists every incident number', async () => {
    const user = userEvent.setup();
    fakeUsersApi({
      'POST /users/:id/deactivate': () =>
        errorResponse(409, 'USER_IS_COMMANDER', 'x', {
          incidents: [
            { id: 'i1', number: 'INC-0001' },
            { id: 'i7', number: 'INC-0007' },
          ],
        }),
    });
    await openUsersPage();

    await user.click(within(row(MEMBER)).getByRole('button', { name: 'Deactivate' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Deactivate' }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('INC-0001');
    expect(alert).toHaveTextContent('INC-0007');
    expect(row(MEMBER)).toHaveTextContent('Active');
  });

  it('SELF_ACTION_NOT_ALLOWED has its own message', async () => {
    const user = userEvent.setup();
    fakeUsersApi({ 'POST /users/:id/deactivate': () => errorResponse(409, 'SELF_ACTION_NOT_ALLOWED') });
    await openUsersPage();

    await user.click(within(row(MEMBER)).getByRole('button', { name: 'Deactivate' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'You cannot do this to your own account.',
    );
  });

  it('TC-2.5-08 deactivate (with confirmation) marks the row inactive, then Reactivate makes it active', async () => {
    const user = userEvent.setup();
    fakeUsersApi();
    await openUsersPage();

    await user.click(within(row(MEMBER)).getByRole('button', { name: 'Deactivate' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Deactivate Cy Member?');
    await user.click(within(dialog).getByRole('button', { name: 'Deactivate' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(within(row(MEMBER)).getByText('Inactive')).toBeInTheDocument());

    await user.click(within(row(MEMBER)).getByRole('button', { name: 'Reactivate' }));
    await waitFor(() => expect(within(row(MEMBER)).getByText('Active')).toBeInTheDocument());
    expect(within(row(MEMBER)).queryByText('Inactive')).not.toBeInTheDocument();
  });

  it('cancelling the deactivate confirmation changes nothing', async () => {
    const user = userEvent.setup();
    const { server } = fakeUsersApi();
    await openUsersPage();

    await user.click(within(row(MEMBER)).getByRole('button', { name: 'Deactivate' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(server.callsTo('POST', `/users/${MEMBER.id}/deactivate`)).toHaveLength(0);
  });

  it('TC-2.5-09 reset password sends the temporary password, shows a message and closes the dialog', async () => {
    const user = userEvent.setup();
    const { server } = fakeUsersApi();
    await openUsersPage();

    await user.click(within(row(MEMBER)).getByRole('button', { name: 'Reset password' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Temporary password'), 'temp-pass-456');
    await user.click(within(dialog).getByRole('button', { name: 'Reset password' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(server.callsTo('POST', `/users/${MEMBER.id}/reset-password`)[0]?.body).toEqual({
      temporaryPassword: 'temp-pass-456',
    });
    expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/Password reset/));
  });

  it('reset password rejects a short temporary password without a request', async () => {
    const user = userEvent.setup();
    const { server } = fakeUsersApi();
    await openUsersPage();

    await user.click(within(row(MEMBER)).getByRole('button', { name: 'Reset password' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Temporary password'), 'short');
    await user.click(within(dialog).getByRole('button', { name: 'Reset password' }));

    expect(await within(dialog).findByText('Password must be at least 8 characters')).toBeInTheDocument();
    expect(server.callsTo('POST', `/users/${MEMBER.id}/reset-password`)).toHaveLength(0);
  });

  it('a failed reactivation shows an error toast', async () => {
    const user = userEvent.setup();
    fakeUsersApi({ 'POST /users/:id/reactivate': () => errorResponse(500, 'INTERNAL_ERROR') });
    await openUsersPage();

    await user.click(within(row(INACTIVE)).getByRole('button', { name: 'Reactivate' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Something went wrong. Please try again.'));
  });
});
