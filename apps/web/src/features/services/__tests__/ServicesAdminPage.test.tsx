import type { ServiceDetail } from '@im/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { makeService, page } from '@/test/incident-fixtures';
import { errorResponse, makeUser, mockApi, type MockHandler } from '@/test/mock-api';
import { renderApp } from '@/test/render';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() }, Toaster: () => null }));

const A = makeService({
  id: '55555555-0000-4000-8000-00000000000a',
  name: 'Checkout API',
  description: 'Cart',
});

function api(role: 'ADMIN' | 'MEMBER' = 'ADMIN', overrides: Record<string, MockHandler> = {}) {
  const services: ServiceDetail[] = [{ ...A }];
  return mockApi({
    'GET /auth/me': () => ({ body: makeUser({ appRole: role }) }),
    'GET /services': ({ query }) => {
      const status = query.get('status');
      const items = services.filter((s) => status === 'ALL' || (status === 'ARCHIVED') === !s.isActive);
      return { body: page(items) };
    },
    'POST /services': ({ body }) => {
      const created = makeService({ id: 'new-1', ...(body as object) });
      services.push(created);
      return { status: 201, body: created };
    },
    'POST /services/:id/archive': ({ params }) => {
      const s = services.find((x) => x.id === params.id)!;
      s.isActive = false;
      return { body: s };
    },
    'POST /services/:id/restore': ({ params }) => {
      const s = services.find((x) => x.id === params.id)!;
      s.isActive = true;
      return { body: s };
    },
    ...overrides,
  });
}

describe('ServicesAdminPage', () => {
  it('TC-4.7-01 shows name, owning team, description and state', async () => {
    api();
    renderApp('/admin/services');
    const row = await screen.findByTestId(`service-row-${A.id}`);
    const cells = within(row).getAllByRole('cell');
    expect(cells[0]).toHaveTextContent('Checkout API');
    expect(cells[1]).toHaveTextContent('Payments');
    expect(cells[2]).toHaveTextContent('Cart');
    expect(cells[3]).toHaveTextContent('Active');
  });

  it('TC-4.7-02 creating a service closes the dialog and the row appears', async () => {
    const user = userEvent.setup();
    api();
    renderApp('/admin/services');
    await user.click(await screen.findByRole('button', { name: 'New service' }));
    await user.type(screen.getByLabelText('Name'), 'Notifications');
    await user.type(screen.getByLabelText('Owning team'), 'Engagement');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Notifications')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('TC-4.7-03 SERVICE_NAME_TAKEN shows on the name field and keeps the dialog open', async () => {
    const user = userEvent.setup();
    api('ADMIN', { 'POST /services': () => errorResponse(409, 'SERVICE_NAME_TAKEN') });
    renderApp('/admin/services');
    await user.click(await screen.findByRole('button', { name: 'New service' }));
    await user.type(screen.getByLabelText('Name'), 'checkout api');
    await user.type(screen.getByLabelText('Owning team'), 'Payments');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('A service with this name already exists.')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('TC-4.7-04 archive then restore toggles the state; there is no delete action', async () => {
    const user = userEvent.setup();
    const server = api();
    renderApp('/admin/services');
    await user.click(await screen.findByRole('button', { name: 'Archive Checkout API' }));
    await vi.waitFor(() => expect(server.callsTo('POST', `/services/${A.id}/archive`)).toHaveLength(1));
    await user.selectOptions(screen.getByLabelText('State'), 'ALL');
    await user.click(await screen.findByRole('button', { name: 'Restore Checkout API' }));
    await vi.waitFor(() => expect(server.callsTo('POST', `/services/${A.id}/restore`)).toHaveLength(1));
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();
  });

  it('TC-4.7-05 a Member sees "Not allowed"', async () => {
    api('MEMBER');
    renderApp('/admin/services');
    expect(await screen.findByRole('heading', { name: 'Not allowed' })).toBeInTheDocument();
  });

  it('TC-4.7-06 the Archived filter and a search send status=ARCHIVED&q=', async () => {
    const user = userEvent.setup();
    const server = api();
    renderApp('/admin/services');
    await screen.findByTestId(`service-row-${A.id}`);
    await user.selectOptions(screen.getByLabelText('State'), 'ARCHIVED');
    await user.type(screen.getByLabelText('Search services'), 'old');
    await vi.waitFor(() => {
      const last = server.callsTo('GET', '/services').at(-1)!;
      expect(last.query.get('status')).toBe('ARCHIVED');
      expect(last.query.get('q')).toBe('old');
    });
  });
});
