import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeAction, makeIncidentDetail } from '@/test/incident-fixtures';
import { localToday } from '../localToday';
import { renderPanel } from './helpers';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() }, Toaster: () => null }));

const originalTz = process.env.TZ;
afterEach(() => {
  vi.useRealTimers();
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

/** A date `days` from the viewer's local today, as YYYY-MM-DD. */
const fromToday = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return localToday(d);
};

describe('Actions panel (read view)', () => {
  it('TC-3.2-01 groups Mitigation then Follow-up with counts, rows in server order', async () => {
    renderPanel({
      actions: [
        makeAction({ title: 'First mitigation' }),
        makeAction({ title: 'A follow-up', type: 'FOLLOW_UP' }),
        makeAction({ title: 'Second mitigation' }),
      ],
    });
    await screen.findByText('First mitigation');
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(['Mitigation (2)', 'Follow-up (1)']);
    const group = screen.getByRole('heading', { name: 'Mitigation (2)' }).parentElement!;
    const titles = within(group)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(titles[0]).toContain('First mitigation');
    expect(titles[1]).toContain('Second mitigation');
    expect(
      within(screen.getByRole('heading', { name: 'Follow-up (1)' }).parentElement!).getByText('A follow-up'),
    ).toBeInTheDocument();
  });

  it('TC-3.2-02 an open action past its due date shows "Overdue" and the date without a timezone shift', async () => {
    process.env.TZ = 'Asia/Kolkata';
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-03T10:00:00'));
    renderPanel({ actions: [makeAction({ title: 'Late one', dueDate: '2026-12-02' })] });
    const row = (await screen.findByText('Late one')).closest('li')!;
    expect(within(row).getByText('Overdue')).toBeInTheDocument();
    const time = row.querySelector('time')!;
    expect(time.getAttribute('datetime')).toBe('2026-12-02');
    expect(time.textContent).toMatch(/2/);
    expect(time.textContent).toMatch(/2026/);
  });

  it('TC-3.2-03 due today, DONE past due and no due date are not overdue', async () => {
    renderPanel({
      actions: [
        makeAction({ title: 'Due today', dueDate: fromToday(0) }),
        makeAction({
          title: 'Done late',
          dueDate: fromToday(-5),
          status: 'DONE',
          endedAt: '2026-12-02T10:00:00.000Z',
        }),
        makeAction({ title: 'No date', dueDate: null }),
        makeAction({ title: 'Cancelled late', dueDate: fromToday(-5), status: 'CANCELLED' }),
      ],
    });
    await screen.findByText('Due today');
    expect(screen.queryByText('Overdue')).not.toBeInTheDocument();
  });

  it('an in-progress action past due is overdue', async () => {
    renderPanel({ actions: [makeAction({ title: 'Slow', dueDate: fromToday(-1), status: 'IN_PROGRESS' })] });
    const row = (await screen.findByText('Slow')).closest('li')!;
    expect(within(row).getByText('Overdue')).toBeInTheDocument();
    expect(within(row).getByText('In progress')).toBeInTheDocument();
  });

  it('TC-3.2-04 an inactive owner gets an "inactive" badge', async () => {
    renderPanel({
      actions: [
        makeAction({
          title: 'Orphan',
          owner: { id: 'bbbbbbbb-0000-4000-8000-0000000000bb', name: 'Gus Gone', isActive: false },
        }),
        makeAction({ title: 'Fine' }),
      ],
    });
    const row = (await screen.findByText('Orphan')).closest('li')!;
    expect(within(row).getByText(/Gus Gone/)).toBeInTheDocument();
    expect(within(row).getByText('inactive')).toBeInTheDocument();
    expect(within(screen.getByText('Fine').closest('li')!).queryByText('inactive')).not.toBeInTheDocument();
  });

  it('TC-3.2-05 a postmortem follow-up has a "from postmortem" marker', async () => {
    renderPanel({
      actions: [
        makeAction({
          title: 'From pm',
          type: 'FOLLOW_UP',
          postmortemId: '99999999-0000-4000-8000-000000000001',
        }),
        makeAction({ title: 'Plain follow-up', type: 'FOLLOW_UP' }),
      ],
    });
    const row = (await screen.findByText('From pm')).closest('li')!;
    expect(within(row).getByText('from postmortem')).toBeInTheDocument();
    expect(
      within(screen.getByText('Plain follow-up').closest('li')!).queryByText('from postmortem'),
    ).not.toBeInTheDocument();
  });

  it('TC-3.2-06 a CLOSED incident shows the read-only note', async () => {
    renderPanel({
      incident: makeIncidentDetail({ id: 'aaaaaaaa-0000-4000-8000-000000000001', status: 'CLOSED' }),
      actions: [makeAction()],
    });
    expect(await screen.findByText(/read-only/)).toBeInTheDocument();
  });

  it('an open incident does not show the read-only note', async () => {
    renderPanel({ actions: [makeAction({ title: 'x' })] });
    await screen.findByText('x');
    expect(screen.queryByText(/read-only/)).not.toBeInTheDocument();
  });

  it('TC-3.2-07 an empty list says "No actions yet"', async () => {
    renderPanel({ actions: [] });
    expect(await screen.findByText('No actions yet')).toBeInTheDocument();
  });

  it('shows an error when the actions cannot be loaded', async () => {
    renderPanel({
      handlers: {
        'GET /incidents/:id/action-items': () => ({
          status: 500,
          body: { error: { code: 'INTERNAL_ERROR', message: 'x', details: {} } },
        }),
      },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the actions');
  });
});
