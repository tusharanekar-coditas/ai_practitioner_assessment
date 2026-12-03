import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { makeAction, makeIncidentDetail, page } from '@/test/incident-fixtures';
import { errorResponse, makeUser } from '@/test/mock-api';
import { localToday } from '../localToday';
import { INCIDENT_ID, renderPanel } from './helpers';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() }, Toaster: () => null }));

const me = makeUser({ id: 'bbbbbbbb-0000-4000-8000-0000000000ff', name: 'Me Member' });
const found = {
  id: 'eeeeeeee-0000-4000-8000-000000000009',
  name: 'Alice Found',
  email: 'alice@example.test',
};
const usersHandler = { 'GET /users': () => ({ body: page([found]) }) };
const ALLOWED = { canChangeStatus: true, canEdit: true };

describe('Add action button (T-3.3)', () => {
  it('TC-3.3-01 shows for a Responder, not for an Observer or a non-participant', async () => {
    const responder = renderPanel({ me, role: 'RESPONDER', actions: [makeAction({ title: 'x' })] });
    expect(await screen.findByRole('button', { name: 'Add action' })).toBeInTheDocument();
    responder.unmount();

    const observer = renderPanel({ me, role: 'OBSERVER', actions: [makeAction({ title: 'x' })] });
    await screen.findByText('x');
    expect(screen.queryByRole('button', { name: 'Add action' })).not.toBeInTheDocument();
    observer.unmount();

    renderPanel({ me, role: null, actions: [makeAction({ title: 'x' })] });
    await screen.findByText('x');
    expect(screen.queryByRole('button', { name: 'Add action' })).not.toBeInTheDocument();
  });

  it('TC-3.3-02 is hidden for the IC on a CLOSED incident', async () => {
    renderPanel({
      me,
      role: 'COMMANDER',
      incident: makeIncidentDetail({ id: INCIDENT_ID, status: 'CLOSED' }),
      actions: [makeAction({ title: 'x' })],
    });
    await screen.findByText('x');
    expect(screen.queryByRole('button', { name: 'Add action' })).not.toBeInTheDocument();
  });
});

describe('create dialog (T-3.3)', () => {
  const open = async (setup: Parameters<typeof renderPanel>[0] = {}) => {
    const user = userEvent.setup();
    const panel = renderPanel({ me, role: 'RESPONDER', handlers: usersHandler, ...setup });
    await user.click(await screen.findByRole('button', { name: 'Add action' }));
    return { user, panel };
  };
  const pickOwner = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.type(await screen.findByLabelText('Owner'), 'ali');
    await user.click(await screen.findByRole('button', { name: /Alice Found/ }));
  };

  it('TC-3.3-03 sends { title, type, ownerId } and refetches the actions on success', async () => {
    const { user, panel } = await open({
      handlers: {
        ...usersHandler,
        'POST /incidents/:id/action-items': () => ({ status: 201, body: makeAction() }),
      },
    });
    await user.type(screen.getByLabelText('Title'), '  Roll back  ');
    await pickOwner(user);
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() =>
      expect(panel.server.callsTo('POST', `/incidents/${INCIDENT_ID}/action-items`)).toHaveLength(1),
    );
    expect(panel.server.callsTo('POST', `/incidents/${INCIDENT_ID}/action-items`)[0]!.body).toEqual({
      title: 'Roll back',
      type: 'MITIGATION',
      ownerId: found.id,
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() =>
      expect(
        panel.server.callsTo('GET', `/incidents/${INCIDENT_ID}/action-items`).length,
      ).toBeGreaterThanOrEqual(2),
    );
    // The owner search used the users endpoint with the typed text.
    expect(panel.server.callsTo('GET', '/users').some((c) => c.query.get('q') === 'ali')).toBe(true);
  });

  it('includes the type, description and due date when filled in', async () => {
    const { user, panel } = await open({
      handlers: {
        ...usersHandler,
        'POST /incidents/:id/action-items': () => ({ status: 201, body: makeAction() }),
      },
    });
    await user.type(screen.getByLabelText('Title'), 'Add alert');
    await user.selectOptions(screen.getByLabelText('Type'), 'FOLLOW_UP');
    await user.type(screen.getByLabelText('Description (optional)'), 'Latency alert');
    await user.type(screen.getByLabelText('Due date (optional)'), '2099-01-02');
    await pickOwner(user);
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() =>
      expect(panel.server.callsTo('POST', `/incidents/${INCIDENT_ID}/action-items`)).toHaveLength(1),
    );
    expect(panel.server.callsTo('POST', `/incidents/${INCIDENT_ID}/action-items`)[0]!.body).toEqual({
      title: 'Add alert',
      type: 'FOLLOW_UP',
      ownerId: found.id,
      description: 'Latency alert',
      dueDate: '2099-01-02',
    });
  });

  it('TC-3.3-04 an empty or 201-char title shows an inline error and sends nothing', async () => {
    const { user, panel } = await open();
    await pickOwner(user);
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Title is required')).toBeInTheDocument();
    await user.click(screen.getByLabelText('Title'));
    await user.paste('a'.repeat(201));
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText(/at most 200 characters/)).toBeInTheDocument();
    expect(panel.server.callsTo('POST', `/incidents/${INCIDENT_ID}/action-items`)).toHaveLength(0);
  });

  it('asks for an owner before sending', async () => {
    const { user, panel } = await open();
    await user.type(screen.getByLabelText('Title'), 'x');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Pick an owner')).toBeInTheDocument();
    expect(panel.server.callsTo('POST', `/incidents/${INCIDENT_ID}/action-items`)).toHaveLength(0);
  });

  it('TC-3.3-05 a due date before local today shows a warning and can still be submitted', async () => {
    const { user, panel } = await open({
      handlers: {
        ...usersHandler,
        'POST /incidents/:id/action-items': () => ({ status: 201, body: makeAction() }),
      },
    });
    await user.type(screen.getByLabelText('Due date (optional)'), '2020-01-01');
    expect(await screen.findByText(/This date is in the past/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Title'), 'Back-fill');
    await pickOwner(user);
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() =>
      expect(panel.server.callsTo('POST', `/incidents/${INCIDENT_ID}/action-items`)).toHaveLength(1),
    );
    expect(localToday() > '2020-01-01').toBe(true);
  });

  it('TC-3.3-06 400 INVALID_OWNER shows a message on the owner field and keeps the dialog open', async () => {
    const { user } = await open({
      handlers: {
        ...usersHandler,
        'POST /incidents/:id/action-items': () => errorResponse(400, 'INVALID_OWNER'),
      },
    });
    await user.type(screen.getByLabelText('Title'), 'x');
    await pickOwner(user);
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText(/cannot own this action/)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('shows a general message for INCIDENT_CLOSED', async () => {
    const { user } = await open({
      handlers: {
        ...usersHandler,
        'POST /incidents/:id/action-items': () => errorResponse(409, 'INCIDENT_CLOSED'),
      },
    });
    await user.type(screen.getByLabelText('Title'), 'x');
    await pickOwner(user);
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText(/incident is closed/)).toBeInTheDocument();
  });
});

describe('edit dialog and row controls (T-3.3)', () => {
  it('TC-3.3-07 the edit dialog has no type field and sends only the changed fields', async () => {
    const action = makeAction({ title: 'Old title', permissions: ALLOWED });
    const user = userEvent.setup();
    const panel = renderPanel({
      me,
      role: 'COMMANDER',
      actions: [action],
      handlers: { 'PATCH /action-items/:id': () => ({ body: action }) },
    });
    await user.click(await screen.findByRole('button', { name: 'Edit Old title' }));
    expect(screen.queryByLabelText('Type')).not.toBeInTheDocument();
    const title = screen.getByLabelText('Title');
    await user.clear(title);
    await user.type(title, 'New title');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(panel.server.callsTo('PATCH', `/action-items/${action.id}`)).toHaveLength(1));
    expect(panel.server.callsTo('PATCH', `/action-items/${action.id}`)[0]!.body).toEqual({
      title: 'New title',
    });
  });

  it('TC-3.3-08 no status menu without canChangeStatus and no Edit without canEdit', async () => {
    renderPanel({
      me,
      role: 'RESPONDER',
      actions: [
        makeAction({ title: 'Locked' }),
        makeAction({ title: 'Status only', permissions: { canChangeStatus: true, canEdit: false } }),
      ],
    });
    const locked = (await screen.findByText('Locked')).closest('li')!;
    expect(within(locked).queryByRole('combobox')).not.toBeInTheDocument();
    expect(within(locked).queryByRole('button', { name: /^Edit/ })).not.toBeInTheDocument();
    const statusOnly = screen.getByText('Status only').closest('li')!;
    expect(within(statusOnly).getByRole('combobox')).toBeInTheDocument();
    expect(within(statusOnly).queryByRole('button', { name: /^Edit/ })).not.toBeInTheDocument();
  });

  it('TC-3.3-09 a DONE action can only be reopened', async () => {
    renderPanel({
      me,
      role: 'COMMANDER',
      actions: [makeAction({ title: 'Finished', status: 'DONE', permissions: ALLOWED })],
    });
    const select = within((await screen.findByText('Finished')).closest('li')!).getByRole(
      'combobox',
    ) as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(['', 'OPEN']);
    expect([...select.options].map((o) => o.textContent)).toEqual(['Change status…', 'Reopen']);
  });

  it('an OPEN action offers In progress, Done and Cancelled', async () => {
    renderPanel({ me, role: 'COMMANDER', actions: [makeAction({ title: 'Fresh', permissions: ALLOWED })] });
    const select = within((await screen.findByText('Fresh')).closest('li')!).getByRole(
      'combobox',
    ) as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(['', 'IN_PROGRESS', 'DONE', 'CANCELLED']);
  });

  it('TC-3.3-10 choosing Done sends the status request and the badge updates after the refetch', async () => {
    const action = makeAction({ title: 'Fresh', permissions: ALLOWED });
    const user = userEvent.setup();
    const panel = renderPanel({
      me,
      role: 'COMMANDER',
      actions: [action],
      handlers: {
        'POST /action-items/:id/status': () => {
          panel.setActions([{ ...action, status: 'DONE', endedAt: '2026-12-03T11:00:00.000Z' }]);
          return { body: { ...action, status: 'DONE' } };
        },
      },
    });
    const row = (await screen.findByText('Fresh')).closest('li')!;
    await user.selectOptions(within(row).getByRole('combobox'), 'DONE');
    await waitFor(() =>
      expect(panel.server.callsTo('POST', `/action-items/${action.id}/status`)).toHaveLength(1),
    );
    expect(panel.server.callsTo('POST', `/action-items/${action.id}/status`)[0]!.body).toEqual({
      status: 'DONE',
    });
    await waitFor(() =>
      expect(within(screen.getByText('Fresh').closest('li')!).getByText('Done')).toBeInTheDocument(),
    );
  });

  it('a refused status change shows its message next to the row', async () => {
    const action = makeAction({ title: 'Fresh', permissions: ALLOWED });
    const user = userEvent.setup();
    renderPanel({
      me,
      role: 'COMMANDER',
      actions: [action],
      handlers: { 'POST /action-items/:id/status': () => errorResponse(409, 'INVALID_TRANSITION') },
    });
    const row = (await screen.findByText('Fresh')).closest('li')!;
    await user.selectOptions(within(row).getByRole('combobox'), 'DONE');
    expect(await within(row).findByRole('alert')).toHaveTextContent(/cannot move to that status/);
  });

  it('TC-3.3-11 on a CLOSED incident a follow-up keeps its status menu but has no Edit button', async () => {
    renderPanel({
      me,
      role: 'COMMANDER',
      incident: makeIncidentDetail({ id: INCIDENT_ID, status: 'CLOSED' }),
      actions: [
        makeAction({
          title: 'Closed follow-up',
          type: 'FOLLOW_UP',
          permissions: { canChangeStatus: true, canEdit: false },
        }),
        makeAction({ title: 'Closed mitigation', permissions: { canChangeStatus: false, canEdit: false } }),
      ],
    });
    const followUp = (await screen.findByText('Closed follow-up')).closest('li')!;
    expect(within(followUp).getByRole('combobox')).toBeInTheDocument();
    expect(within(followUp).queryByRole('button', { name: /^Edit/ })).not.toBeInTheDocument();
    const mitigation = screen.getByText('Closed mitigation').closest('li')!;
    expect(within(mitigation).queryByRole('combobox')).not.toBeInTheDocument();
  });
});
