import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { makeParticipant, page } from '@/test/incident-fixtures';
import { errorResponse, makeUser } from '@/test/mock-api';
import { asParticipant, INCIDENT_ID, renderPanel } from './helpers';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() }, Toaster: () => null }));

const me = makeUser({ id: 'bbbbbbbb-0000-4000-8000-0000000000ff', name: 'Me Member' });
const resp = makeParticipant({ role: 'RESPONDER', name: 'Rita Responder' });
const cl = makeParticipant({ role: 'COMMS_LEAD', name: 'Carl Comms' });
const gone = makeParticipant({ role: 'RESPONDER', name: 'Gus Gone', isActive: false });
const found = {
  id: 'eeeeeeee-0000-4000-8000-000000000009',
  name: 'Alice Found',
  email: 'alice@example.test',
};

const options = (select: HTMLElement) => [...(select as HTMLSelectElement).options];

describe('hand-off dialog (IC)', () => {
  it('TC-2.5-01 lists participants except the IC, defaults to Responder, offers all three roles', async () => {
    const user = userEvent.setup();
    renderPanel({ me, people: [asParticipant(me, 'COMMANDER'), resp, gone] });
    await user.click(await screen.findByRole('button', { name: 'Hand off command' }));
    const target = await screen.findByLabelText('New Incident Commander');
    // The IC and the deactivated person cannot be picked.
    expect(options(target).map((o) => o.text)).toEqual(['Rita Responder']);
    const role = screen.getByLabelText('Role of the current Commander afterwards') as HTMLSelectElement;
    expect(role.value).toBe('RESPONDER');
    expect(options(role).map((o) => o.value)).toEqual(['RESPONDER', 'OBSERVER', 'COMMS_LEAD']);
  });

  it('TC-2.5-02 Comms Lead is disabled when someone else holds it, enabled when the target is the Comms Lead', async () => {
    const user = userEvent.setup();
    renderPanel({ me, people: [asParticipant(me, 'COMMANDER'), resp, cl] });
    await user.click(await screen.findByRole('button', { name: 'Hand off command' }));
    const target = await screen.findByLabelText('New Incident Commander');
    const role = screen.getByLabelText('Role of the current Commander afterwards');
    await user.selectOptions(target, 'Rita Responder');
    expect(options(role).find((o) => o.value === 'COMMS_LEAD')!.disabled).toBe(true);
    await user.selectOptions(target, 'Carl Comms');
    expect(options(role).find((o) => o.value === 'COMMS_LEAD')!.disabled).toBe(false);
  });

  it('"Make Commander" in a row menu opens the dialog with that person selected', async () => {
    const user = userEvent.setup();
    renderPanel({ me, people: [asParticipant(me, 'COMMANDER'), resp, cl] });
    await user.click(await screen.findByRole('button', { name: 'Manage Carl Comms' }));
    await user.click(screen.getByRole('menuitem', { name: 'Make Commander' }));
    const target = (await screen.findByLabelText('New Incident Commander')) as HTMLSelectElement;
    expect(target.value).toBe(cl.userId);
  });

  it('TC-2.5-06 a successful hand-off sends the choice and invalidates participants, detail and list', async () => {
    const user = userEvent.setup();
    const panel = renderPanel({
      me,
      people: [asParticipant(me, 'COMMANDER'), resp],
      handlers: {
        'POST /incidents/:id/commander': () => ({
          body: { commander: { ...resp, role: 'COMMANDER' }, formerCommander: asParticipant(me, 'OBSERVER') },
        }),
      },
    });
    await screen.findByRole('button', { name: 'Hand off command' });
    panel.queryClient.setQueryData(['incidents', 'detail', INCIDENT_ID], { id: INCIDENT_ID });
    panel.queryClient.setQueryData(['incidents', 'detail', panel.incident.number], { id: INCIDENT_ID });
    panel.queryClient.setQueryData(['incidents', 'list', { page: 1 }], page([]));

    await user.click(screen.getByRole('button', { name: 'Hand off command' }));
    await user.selectOptions(
      await screen.findByLabelText('Role of the current Commander afterwards'),
      'OBSERVER',
    );
    await user.click(screen.getByRole('button', { name: 'Hand off' }));

    await waitFor(() =>
      expect(panel.server.callsTo('POST', `/incidents/${INCIDENT_ID}/commander`)[0]!.body).toEqual({
        userId: resp.userId,
        formerCommanderRole: 'OBSERVER',
      }),
    );
    const invalidated = (key: unknown[]) => panel.queryClient.getQueryState(key)?.isInvalidated;
    await waitFor(() => expect(invalidated(['incidents', 'detail', INCIDENT_ID])).toBe(true));
    expect(invalidated(['incidents', 'detail', panel.incident.number])).toBe(true);
    expect(invalidated(['incidents', 'list', { page: 1 }])).toBe(true);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('a refused hand-off shows its message in the dialog', async () => {
    const user = userEvent.setup();
    renderPanel({
      me,
      people: [asParticipant(me, 'COMMANDER'), resp],
      handlers: { 'POST /incidents/:id/commander': () => errorResponse(409, 'USER_INACTIVE') },
    });
    await user.click(await screen.findByRole('button', { name: 'Hand off command' }));
    await user.click(await screen.findByRole('button', { name: 'Hand off' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('deactivated');
  });
});

describe('who sees which command control', () => {
  it('TC-2.5-03 an Admin who is not IC sees Reassign Commander, searches all active users, and no Hand off', async () => {
    const user = userEvent.setup();
    const admin = makeUser({ ...me, appRole: 'ADMIN' });
    const panel = renderPanel({
      me: admin,
      people: [makeParticipant({ role: 'COMMANDER', name: 'Ida IC' }), resp],
      handlers: {
        'GET /users': () => ({ body: page([found]) }),
        'POST /incidents/:id/commander': () => ({
          body: { commander: makeParticipant({ role: 'COMMANDER' }), formerCommander: resp },
        }),
      },
    });
    expect(screen.queryByRole('button', { name: 'Hand off command' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Reassign Commander' }));
    expect(screen.queryByRole('button', { name: 'Hand off command' })).not.toBeInTheDocument();
    await user.type(await screen.findByLabelText('New Incident Commander'), 'ali');
    await user.click(await screen.findByRole('button', { name: /Alice Found/ }));
    await user.click(screen.getByRole('button', { name: 'Reassign' }));
    await waitFor(() =>
      expect(panel.server.callsTo('POST', `/incidents/${INCIDENT_ID}/commander`)[0]!.body).toEqual({
        userId: found.id,
        formerCommanderRole: 'RESPONDER',
      }),
    );
  });

  it('TC-2.5-04 an Admin who is IC sees Hand off command, not Reassign Commander', async () => {
    const admin = makeUser({ ...me, appRole: 'ADMIN' });
    renderPanel({ me: admin, people: [asParticipant(admin, 'COMMANDER'), resp] });
    expect(await screen.findByRole('button', { name: 'Hand off command' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reassign Commander' })).not.toBeInTheDocument();
  });

  it('TC-2.5-05 a Member who is not IC sees neither', async () => {
    renderPanel({ me, people: [makeParticipant({ role: 'COMMANDER' }), asParticipant(me, 'RESPONDER')] });
    await screen.findByRole('button', { name: 'Leave' });
    expect(screen.queryByRole('button', { name: 'Hand off command' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reassign Commander' })).not.toBeInTheDocument();
  });
});
