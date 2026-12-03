import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { makeParticipant, page } from '@/test/incident-fixtures';
import { errorResponse, makeUser } from '@/test/mock-api';
import { asParticipant, INCIDENT_ID, renderPanel } from './helpers';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() }, Toaster: () => null }));

const me = makeUser({ id: 'bbbbbbbb-0000-4000-8000-0000000000ff', name: 'Me Member' });
const resp = makeParticipant({ role: 'RESPONDER', name: 'Rita Responder' });
const obs = makeParticipant({ role: 'OBSERVER', name: 'Olga Observer' });
const found = {
  id: 'eeeeeeee-0000-4000-8000-000000000009',
  name: 'Alice Found',
  email: 'alice@example.test',
};

const usersHandler = { 'GET /users': () => ({ body: page([found]) }) };

describe('IC controls', () => {
  it('TC-2.4-01 Add person and row menus show for the IC only, not for a Responder or an Admin who is not IC', async () => {
    const ic = renderPanel({ me, people: [asParticipant(me, 'COMMANDER'), resp] });
    expect(await screen.findByRole('button', { name: 'Add person' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Manage Rita Responder' })).toBeInTheDocument();
    ic.unmount();

    const asResponder = renderPanel({
      me,
      people: [makeParticipant({ role: 'COMMANDER' }), asParticipant(me, 'RESPONDER')],
    });
    await screen.findByRole('button', { name: 'Leave' });
    expect(screen.queryByRole('button', { name: 'Add person' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Manage / })).not.toBeInTheDocument();
    asResponder.unmount();

    renderPanel({
      me: makeUser({ ...me, appRole: 'ADMIN' }),
      people: [makeParticipant({ role: 'COMMANDER', name: 'Ida IC' }), resp],
    });
    await screen.findByText('Rita Responder');
    expect(screen.queryByRole('button', { name: 'Add person' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Manage / })).not.toBeInTheDocument();
  });

  it('TC-2.4-02 the add dialog offers no Commander, and Comms Lead is disabled while someone holds it', async () => {
    const user = userEvent.setup();
    renderPanel({
      me,
      people: [asParticipant(me, 'COMMANDER'), makeParticipant({ role: 'COMMS_LEAD', name: 'Carl' })],
      handlers: usersHandler,
    });
    await user.click(await screen.findByRole('button', { name: 'Add person' }));
    const select = await screen.findByLabelText('Role');
    const options = [...(select as HTMLSelectElement).options];
    expect(options.map((o) => o.value)).toEqual(['COMMS_LEAD', 'RESPONDER', 'OBSERVER']);
    expect(options.find((o) => o.value === 'COMMS_LEAD')!.disabled).toBe(true);
  });

  it('Comms Lead is enabled in the add dialog when nobody holds it', async () => {
    const user = userEvent.setup();
    renderPanel({ me, people: [asParticipant(me, 'COMMANDER')], handlers: usersHandler });
    await user.click(await screen.findByRole('button', { name: 'Add person' }));
    const select = (await screen.findByLabelText('Role')) as HTMLSelectElement;
    expect(select.options[0]!.disabled).toBe(false);
  });

  it('TC-2.4-03 typing in the user picker queries the users key with the text', async () => {
    const user = userEvent.setup();
    const panel = renderPanel({ me, people: [asParticipant(me, 'COMMANDER')], handlers: usersHandler });
    await user.click(await screen.findByRole('button', { name: 'Add person' }));
    await user.type(await screen.findByLabelText('Find a person'), 'ali');
    expect(await screen.findByText('Alice Found')).toBeInTheDocument();
    await waitFor(() => expect(panel.queryClient.getQueryData(['users', 'ali'])).toBeDefined());
    const last = panel.server.callsTo('GET', '/users').at(-1)!;
    expect(last.query.get('q')).toBe('ali');
  });

  it('adding sends the picked user and role and closes the dialog', async () => {
    const user = userEvent.setup();
    const panel = renderPanel({
      me,
      people: [asParticipant(me, 'COMMANDER')],
      handlers: {
        ...usersHandler,
        'POST /incidents/:id/participants': () => ({
          status: 201,
          body: makeParticipant({ userId: found.id, name: found.name }),
        }),
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Add person' }));
    await user.type(await screen.findByLabelText('Find a person'), 'ali');
    await user.click(await screen.findByRole('button', { name: /Alice Found/ }));
    await user.selectOptions(screen.getByLabelText('Role'), 'OBSERVER');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() =>
      expect(panel.server.callsTo('POST', `/incidents/${INCIDENT_ID}/participants`)[0]!.body).toEqual({
        userId: found.id,
        role: 'OBSERVER',
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('TC-2.4-04 USER_INACTIVE and ALREADY_PARTICIPANT show their message and keep the dialog open', async () => {
    const user = userEvent.setup();
    let code = 'USER_INACTIVE';
    renderPanel({
      me,
      people: [asParticipant(me, 'COMMANDER')],
      handlers: {
        ...usersHandler,
        'POST /incidents/:id/participants': () => errorResponse(409, code),
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Add person' }));
    await user.type(await screen.findByLabelText('Find a person'), 'ali');
    await user.click(await screen.findByRole('button', { name: /Alice Found/ }));
    await user.click(screen.getByRole('button', { name: 'Add' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('deactivated');
    code = 'ALREADY_PARTICIPANT';
    await user.click(within(dialog).getByRole('button', { name: 'Add' }));
    await waitFor(() =>
      expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('already part of'),
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('TC-2.4-05 the IC row has no menu, so no Change role or Remove for the IC', async () => {
    renderPanel({ me, people: [asParticipant(me, 'COMMANDER'), resp] });
    await screen.findByText('Rita Responder');
    expect(screen.queryByRole('button', { name: `Manage ${me.name}` })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Remove' })).not.toBeInTheDocument();
  });

  it('the row menu offers Change role and Remove, and Change role sends the new role', async () => {
    const user = userEvent.setup();
    const panel = renderPanel({
      me,
      people: [asParticipant(me, 'COMMANDER'), resp],
      handlers: {
        'PATCH /incidents/:id/participants/:userId': () => ({ body: { ...resp, role: 'COMMS_LEAD' } }),
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Manage Rita Responder' }));
    expect(screen.getByRole('menuitem', { name: 'Remove' })).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'Change role' }));
    await user.selectOptions(screen.getByLabelText('New role for Rita Responder'), 'COMMS_LEAD');
    await user.click(screen.getByRole('button', { name: 'Save role' }));
    await waitFor(() =>
      expect(
        panel.server.callsTo('PATCH', `/incidents/${INCIDENT_ID}/participants/${resp.userId}`)[0]!.body,
      ).toEqual({ role: 'COMMS_LEAD' }),
    );
  });

  it('a deactivated participant can only be removed', async () => {
    const user = userEvent.setup();
    const gone = makeParticipant({ role: 'RESPONDER', name: 'Gus Gone', isActive: false });
    renderPanel({ me, people: [asParticipant(me, 'COMMANDER'), gone] });
    await user.click(await screen.findByRole('button', { name: 'Manage Gus Gone' }));
    expect(screen.queryByRole('menuitem', { name: 'Change role' })).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Remove' })).toBeInTheDocument();
  });

  it('TC-2.4-06 Remove asks for confirmation, calls the API, and the row disappears after the refetch', async () => {
    const user = userEvent.setup();
    const ic = asParticipant(me, 'COMMANDER');
    const panel = renderPanel({
      me,
      people: [ic, obs],
      handlers: { 'DELETE /incidents/:id/participants/:userId': () => ({ status: 204 }) },
    });
    await user.click(await screen.findByRole('button', { name: 'Manage Olga Observer' }));
    await user.click(screen.getByRole('menuitem', { name: 'Remove' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Remove Olga Observer?');
    panel.setPeople([ic]);
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() =>
      expect(
        panel.server.callsTo('DELETE', `/incidents/${INCIDENT_ID}/participants/${obs.userId}`),
      ).toHaveLength(1),
    );
    await waitFor(() => expect(screen.queryByText('Olga Observer')).not.toBeInTheDocument());
  });
});
