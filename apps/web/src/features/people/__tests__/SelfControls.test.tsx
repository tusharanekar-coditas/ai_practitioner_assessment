import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { makeParticipant } from '@/test/incident-fixtures';
import { errorResponse, makeUser } from '@/test/mock-api';
import { asParticipant, INCIDENT_ID, renderPanel } from './helpers';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() }, Toaster: () => null }));

const me = makeUser({ id: 'bbbbbbbb-0000-4000-8000-0000000000ff', name: 'Me Member' });
const ic = makeParticipant({ role: 'COMMANDER', name: 'Ida IC' });

describe('self controls', () => {
  it('TC-2.3-01 a non-participant sees Join with Responder and Observer, and no Leave', async () => {
    renderPanel({ me, people: [ic] });
    const select = await screen.findByLabelText('Join as');
    expect(screen.getByRole('button', { name: 'Join' })).toBeInTheDocument();
    expect([...(select as HTMLSelectElement).options].map((o) => o.text)).toEqual(['Responder', 'Observer']);
    expect(screen.queryByRole('button', { name: 'Leave' })).not.toBeInTheDocument();
  });

  it('TC-2.3-02 joining as Observer sends OBSERVER and refetches the list', async () => {
    const user = userEvent.setup();
    const view = asParticipant(me, 'OBSERVER');
    const panel = renderPanel({
      me,
      people: [ic],
      handlers: { 'POST /incidents/:id/participants/me': () => ({ status: 201, body: view }) },
    });
    await user.selectOptions(await screen.findByLabelText('Join as'), 'OBSERVER');
    panel.setPeople([ic, view]);
    await user.click(screen.getByRole('button', { name: 'Join' }));
    await waitFor(() =>
      expect(panel.server.callsTo('POST', `/incidents/${INCIDENT_ID}/participants/me`)[0]!.body).toEqual({
        role: 'OBSERVER',
      }),
    );
    expect(await screen.findByRole('button', { name: 'Leave' })).toBeInTheDocument();
    expect(panel.server.callsTo('GET', `/incidents/${INCIDENT_ID}/participants`)).toHaveLength(2);
  });

  it('TC-2.3-03 ALREADY_PARTICIPANT shows its message', async () => {
    const user = userEvent.setup();
    renderPanel({
      me,
      people: [ic],
      handlers: {
        'POST /incidents/:id/participants/me': () => errorResponse(409, 'ALREADY_PARTICIPANT'),
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Join' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('already part of this incident');
  });

  it('TC-2.3-04 a Responder sees "Switch to Observer" and "Leave"; switching sends the change', async () => {
    const user = userEvent.setup();
    const mine = asParticipant(me, 'RESPONDER');
    const panel = renderPanel({
      me,
      people: [ic, mine],
      handlers: {
        'PATCH /incidents/:id/participants/:userId': () => ({ body: { ...mine, role: 'OBSERVER' } }),
        'DELETE /incidents/:id/participants/me': () => ({ status: 204 }),
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Switch to Observer' }));
    await waitFor(() =>
      expect(
        panel.server.callsTo('PATCH', `/incidents/${INCIDENT_ID}/participants/${me.id}`)[0]!.body,
      ).toEqual({
        role: 'OBSERVER',
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Leave' }));
    await waitFor(() =>
      expect(panel.server.callsTo('DELETE', `/incidents/${INCIDENT_ID}/participants/me`)).toHaveLength(1),
    );
  });

  it('TC-2.3-05 a Comms Lead can step down to Responder or Observer, and leave', async () => {
    const user = userEvent.setup();
    const mine = asParticipant(me, 'COMMS_LEAD');
    const panel = renderPanel({
      me,
      people: [ic, mine],
      handlers: {
        'PATCH /incidents/:id/participants/:userId': () => ({ body: { ...mine, role: 'OBSERVER' } }),
      },
    });
    await user.selectOptions(await screen.findByLabelText('Step down to'), 'OBSERVER');
    await user.click(screen.getByRole('button', { name: 'Step down' }));
    await waitFor(() =>
      expect(
        panel.server.callsTo('PATCH', `/incidents/${INCIDENT_ID}/participants/${me.id}`)[0]!.body,
      ).toEqual({
        role: 'OBSERVER',
      }),
    );
    expect(screen.getByRole('button', { name: 'Leave' })).toBeEnabled();
  });

  it('TC-2.3-06 the IC has Leave disabled with "Hand off command first" and no switch control', async () => {
    renderPanel({ me, people: [asParticipant(me, 'COMMANDER')] });
    const leave = await screen.findByRole('button', { name: 'Leave' });
    expect(leave).toBeDisabled();
    expect(screen.getByText('Hand off command first')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Switch to/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Step down' })).not.toBeInTheDocument();
  });
});
