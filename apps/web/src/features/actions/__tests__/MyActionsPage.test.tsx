import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ActionItemView } from '@im/shared';
import { makeAction, page } from '@/test/incident-fixtures';
import type { MockHandler } from '@/test/mock-api';
import { makeUser, mockApi } from '@/test/mock-api';
import { renderApp } from '@/test/render';
import { localToday } from '../localToday';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() }, Toaster: () => null }));

const ALLOWED = { canChangeStatus: true, canEdit: true };

function setup(actions: ActionItemView[], extra: Record<string, MockHandler> = {}) {
  return mockApi({
    'GET /auth/me': () => ({ body: makeUser() }),
    'GET /me/action-items': () => ({ body: page(actions) }),
    ...extra,
  });
}

describe('My actions page (T-3.4)', () => {
  it('TC-3.4-01 the nav link goes to /my-actions and the first request uses the default filters', async () => {
    const server = setup([makeAction({ title: 'Mine', permissions: ALLOWED })]);
    const user = userEvent.setup();
    renderApp('/');
    await user.click(await screen.findByRole('link', { name: 'My actions' }));
    expect(await screen.findByRole('heading', { name: 'My actions' })).toBeInTheDocument();
    await screen.findByText('Mine');
    const query = server.callsTo('GET', '/me/action-items')[0]!.query;
    expect(query.get('status')).toBe('OPEN,IN_PROGRESS');
    expect(query.get('sort')).toBe('dueDate');
    expect(query.get('order')).toBe('asc');
    expect(screen.getByRole('link', { name: 'My actions' })).toHaveAttribute('aria-current', 'page');
  });

  it('TC-3.4-02 a row shows title, incident link, incident status, type, status, due date and Overdue', async () => {
    setup([
      makeAction({
        title: 'Late fix',
        type: 'FOLLOW_UP',
        status: 'IN_PROGRESS',
        dueDate: '2020-01-02',
        incident: {
          id: 'aaaaaaaa-0000-4000-8000-000000000042',
          number: 'INC-0042',
          title: 'DB down',
          status: 'RESOLVED',
        },
        permissions: ALLOWED,
      }),
    ]);
    renderApp('/my-actions');
    const row = (await screen.findByText('Late fix')).closest('tr')!;
    const link = within(row).getByRole('link', { name: 'INC-0042' });
    expect(link).toHaveAttribute('href', '/incidents/INC-0042');
    expect(row).toHaveTextContent('DB down');
    expect(within(row).getByText('Resolved')).toBeInTheDocument();
    expect(within(row).getByText('Follow-up')).toBeInTheDocument();
    expect(within(row).getByText('In progress')).toBeInTheDocument();
    expect(within(row).getByText('Overdue')).toBeInTheDocument();
    expect(row.querySelector('time')!.getAttribute('datetime')).toBe('2020-01-02');
  });

  it('TC-3.4-03 "Overdue only" adds dueBefore with the local today', async () => {
    const server = setup([makeAction({ title: 'Mine' })]);
    const user = userEvent.setup();
    renderApp('/my-actions');
    await screen.findByText('Mine');
    await user.click(screen.getByLabelText('Overdue only'));
    await waitFor(() =>
      expect(
        server.callsTo('GET', '/me/action-items').some((c) => c.query.get('dueBefore') === localToday()),
      ).toBe(true),
    );
  });

  it('TC-3.4-04 the status filter "All" and the type filter change the request', async () => {
    const server = setup([makeAction({ title: 'Mine' })]);
    const user = userEvent.setup();
    const app = renderApp('/my-actions');
    await screen.findByText('Mine');
    await user.selectOptions(screen.getByLabelText('Status'), 'ALL');
    await waitFor(() =>
      expect(server.callsTo('GET', '/me/action-items').some((c) => c.query.get('status') === 'ALL')).toBe(
        true,
      ),
    );
    await user.selectOptions(screen.getByLabelText('Type'), 'FOLLOW_UP');
    await waitFor(() =>
      expect(server.callsTo('GET', '/me/action-items').some((c) => c.query.get('type') === 'FOLLOW_UP')).toBe(
        true,
      ),
    );
    // Each filter combination is its own query.
    const keys = app.queryClient.getQueryCache().findAll({ queryKey: ['actions', 'mine'] });
    expect(keys.length).toBeGreaterThanOrEqual(3);
  });

  it('TC-3.4-05 sort by Updated, descending', async () => {
    const server = setup([makeAction({ title: 'Mine' })]);
    const user = userEvent.setup();
    renderApp('/my-actions');
    await screen.findByText('Mine');
    await user.selectOptions(screen.getByLabelText('Sort by'), 'updatedAt');
    await user.selectOptions(screen.getByLabelText('Order'), 'desc');
    await waitFor(() =>
      expect(
        server
          .callsTo('GET', '/me/action-items')
          .some((c) => c.query.get('sort') === 'updatedAt' && c.query.get('order') === 'desc'),
      ).toBe(true),
    );
  });

  it('TC-3.4-06 an inline status change sends the request and refetches My actions', async () => {
    const action = makeAction({ title: 'Mine', permissions: ALLOWED });
    const server = setup([action], {
      'POST /action-items/:id/status': () => ({ body: { ...action, status: 'DONE' } }),
    });
    const user = userEvent.setup();
    renderApp('/my-actions');
    const row = (await screen.findByText('Mine')).closest('tr')!;
    await user.selectOptions(within(row).getByRole('combobox'), 'DONE');
    await waitFor(() => expect(server.callsTo('POST', `/action-items/${action.id}/status`)).toHaveLength(1));
    expect(server.callsTo('POST', `/action-items/${action.id}/status`)[0]!.body).toEqual({ status: 'DONE' });
    await waitFor(() => expect(server.callsTo('GET', '/me/action-items').length).toBeGreaterThanOrEqual(2));
  });

  it('TC-3.4-07 on a Closed incident a mitigation is read-only and a follow-up keeps its status control', async () => {
    const closed = {
      id: 'aaaaaaaa-0000-4000-8000-000000000043',
      number: 'INC-0043',
      title: 'Old one',
      status: 'CLOSED' as const,
    };
    setup([
      makeAction({
        title: 'Stuck mitigation',
        incident: closed,
        permissions: { canChangeStatus: false, canEdit: false },
      }),
      makeAction({
        title: 'Open follow-up',
        type: 'FOLLOW_UP',
        incident: closed,
        permissions: { canChangeStatus: true, canEdit: false },
      }),
    ]);
    renderApp('/my-actions');
    const mitigation = (await screen.findByText('Stuck mitigation')).closest('tr')!;
    expect(within(mitigation).getByText('read-only')).toBeInTheDocument();
    expect(within(mitigation).queryByRole('combobox')).not.toBeInTheDocument();
    const followUp = screen.getByText('Open follow-up').closest('tr')!;
    expect(within(followUp).getByRole('combobox')).toBeInTheDocument();
    expect(within(followUp).queryByText('read-only')).not.toBeInTheDocument();
  });

  it('TC-3.4-08 no actions shows "Nothing assigned to you"', async () => {
    setup([]);
    renderApp('/my-actions');
    expect(await screen.findByText('Nothing assigned to you')).toBeInTheDocument();
  });

  it('shows an error when the list cannot be loaded', async () => {
    setup([], {
      'GET /me/action-items': () => ({
        status: 500,
        body: { error: { code: 'INTERNAL_ERROR', message: 'x', details: {} } },
      }),
    });
    renderApp('/my-actions');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load your actions');
  });
});
