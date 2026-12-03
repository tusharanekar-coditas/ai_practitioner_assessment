import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeIncidentDetail, makeParticipant } from '@/test/incident-fixtures';
import { renderPanel } from './helpers';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() }, Toaster: () => null }));

const originalTz = process.env.TZ;
afterEach(() => {
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

describe('People panel (read-only)', () => {
  it('TC-2.2-01 shows the groups in role order with counts and "None" for an empty group', async () => {
    renderPanel({
      people: [
        makeParticipant({ role: 'RESPONDER', name: 'Rita' }),
        makeParticipant({ role: 'COMMANDER', name: 'Ida' }),
        makeParticipant({ role: 'COMMS_LEAD', name: 'Carl' }),
        makeParticipant({ role: 'RESPONDER', name: 'Rob' }),
      ],
    });
    await screen.findByText('Ida');
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(['Commander', 'Comms Lead', 'Responders (2)', 'Observers (0)']);
    const observers = screen.getByRole('heading', { name: 'Observers (0)' }).parentElement!;
    expect(within(observers).getByText('None')).toBeInTheDocument();
    const responders = screen.getByRole('heading', { name: 'Responders (2)' }).parentElement!;
    expect(within(responders).getByText('Rita')).toBeInTheDocument();
    expect(within(responders).getByText('Rob')).toBeInTheDocument();
  });

  it('TC-2.2-02 a deactivated participant gets a "deactivated" badge', async () => {
    renderPanel({
      people: [
        makeParticipant({ role: 'COMMANDER', name: 'Ida' }),
        makeParticipant({ role: 'RESPONDER', name: 'Gus', isActive: false }),
      ],
    });
    const row = (await screen.findByText('Gus')).closest('li')!;
    expect(within(row).getByText('deactivated')).toBeInTheDocument();
    const ida = screen.getByText('Ida').closest('li')!;
    expect(within(ida).queryByText('deactivated')).not.toBeInTheDocument();
  });

  it('TC-2.2-03 "since" is shown in the browser time zone', async () => {
    process.env.TZ = 'Asia/Kolkata';
    renderPanel({
      people: [makeParticipant({ role: 'COMMANDER', name: 'Ida', roleSince: '2026-12-03T10:00:00.000Z' })],
    });
    const time = (await screen.findByText(/^since /)) as HTMLTimeElement;
    expect(time.textContent).toMatch(/3:30/);
    expect(time.getAttribute('datetime')).toBe('2026-12-03T10:00:00.000Z');
  });

  it('TC-2.2-04 a CLOSED incident shows the panel without any button or menu, even for the IC', async () => {
    const me = makeParticipant({ role: 'COMMANDER', name: 'Ida' });
    renderPanel({
      incident: makeIncidentDetail({ status: 'CLOSED' }),
      me: {
        id: me.userId,
        name: 'Ida',
        email: me.email,
        appRole: 'MEMBER',
        isActive: true,
        mustChangePassword: false,
        lastLoginAt: null,
        deactivatedAt: null,
        createdAt: '2026-11-01T10:00:00.000Z',
      },
      people: [me, makeParticipant({ role: 'RESPONDER', name: 'Rita' })],
    });
    await screen.findByText('Rita');
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryAllByRole('menu')).toHaveLength(0);
  });

  it('TC-2.2-05 rows wrap instead of scrolling sideways, so the panel fits a 768 px tablet', async () => {
    renderPanel({ people: [makeParticipant({ role: 'COMMANDER', name: 'A very long name '.repeat(6) })] });
    const row = (await screen.findByText(/A very long name/)).closest('li')!;
    expect(row.className).toContain('flex-wrap');
    expect(screen.getByRole('heading', { name: 'People' }).closest('section')!.className).not.toMatch(
      /overflow-x|min-w-\[/,
    );
  });

  it('shows an error line instead of crashing when the list cannot be loaded', async () => {
    renderPanel({ handlers: { 'GET /incidents/:id/participants': () => ({ status: 500, body: {} }) } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the people');
  });
});
