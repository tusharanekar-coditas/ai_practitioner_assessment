import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { makeIncidentSummary, page } from '@/test/incident-fixtures';
import { makeUser, mockApi } from '@/test/mock-api';
import { renderApp } from '@/test/render';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() }, Toaster: () => null }));

const STATS = {
  active: { SEV1: 2, SEV2: 0, SEV3: 1, SEV4: 0, total: 3 },
  resolvedAwaitingClose: 1,
};

function api(role: 'ADMIN' | 'MEMBER' = 'MEMBER') {
  return mockApi({
    'GET /auth/me': () => ({ body: makeUser({ appRole: role }) }),
    'GET /incidents/stats': () => ({ body: STATS }),
    'GET /incidents': () => ({
      body: page([
        makeIncidentSummary({ number: 'INC-0007', title: 'Checkout is failing' }),
        makeIncidentSummary({ id: 'b', number: 'INC-0008', title: 'Search is slow', severity: 'SEV3' }),
      ]),
    }),
  });
}

describe('DashboardPage', () => {
  it('TC-4.2-01 shows the counts per severity and the resolved-awaiting-close tile', async () => {
    api();
    renderApp('/');
    expect(await screen.findByLabelText('Active SEV1: 2')).toBeInTheDocument();
    expect(screen.getByLabelText('Active SEV2: 0')).toBeInTheDocument();
    expect(screen.getByLabelText('Active SEV3: 1')).toBeInTheDocument();
    expect(screen.getByLabelText('Active SEV4: 0')).toBeInTheDocument();
    expect(screen.getByLabelText('Resolved, awaiting close: 1')).toBeInTheDocument();
  });

  it('TC-4.2-02 lists active incidents with links to their pages, asking only for active statuses', async () => {
    const server = api();
    renderApp('/');
    const link = await screen.findByRole('link', { name: 'INC-0007' });
    expect(link).toHaveAttribute('href', '/incidents/INC-0007');
    expect(screen.getByText('Search is slow')).toBeInTheDocument();
    const call = server.callsTo('GET', '/incidents')[0]!;
    expect(call.query.getAll('status')).toEqual(['INVESTIGATING', 'IDENTIFIED', 'MONITORING']);
  });

  it('TC-4.2-03 nav: Services shows for an Admin only; Dashboard and Incidents for both', async () => {
    api('ADMIN');
    const admin = renderApp('/');
    let nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Services' })).toHaveAttribute('href', '/admin/services');
    expect(within(nav).getByRole('link', { name: 'Dashboard' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Incidents' })).toBeInTheDocument();
    admin.unmount();

    api('MEMBER');
    renderApp('/');
    nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByRole('link', { name: 'Services' })).not.toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Incidents' })).toBeInTheDocument();
  });

  it('TC-4.2-04 Declare incident goes to /incidents/new', async () => {
    const user = userEvent.setup();
    api();
    const { getUrl } = renderApp('/');
    await user.click(await screen.findByRole('link', { name: 'Declare incident' }));
    expect(getUrl()).toBe('/incidents/new');
  });
});
