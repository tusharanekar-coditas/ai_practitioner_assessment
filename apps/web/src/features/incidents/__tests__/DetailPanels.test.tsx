import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  NO_RIGHTS,
  makeIncidentDetail,
  makeService,
  makeTimelineEntry,
  page,
} from '@/test/incident-fixtures';
import { makeUser, mockApi, type MockHandler } from '@/test/mock-api';
import { renderApp } from '@/test/render';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() }, Toaster: () => null }));

const A = makeService({ id: '55555555-0000-4000-8000-00000000000a', name: 'Checkout API' });
const B = makeService({ id: '55555555-0000-4000-8000-00000000000b', name: 'Payments Gateway' });
const OLD = makeService({
  id: '55555555-0000-4000-8000-00000000000c',
  name: 'Legacy Reports',
  isActive: false,
});

function api(incident = makeIncidentDetail(), overrides: Record<string, MockHandler> = {}) {
  return mockApi({
    'GET /auth/me': () => ({ body: makeUser() }),
    'GET /incidents/:ref': () => ({ body: incident }),
    'GET /incidents/:id/timeline': () => ({ body: page([]) }),
    'GET /services': () => ({ body: page([A, B]) }),
    ...overrides,
  });
}

describe('summary panel', () => {
  it('TC-4.6-01 editing the summary sends only the changed field and shows the new text', async () => {
    const user = userEvent.setup();
    const incident = makeIncidentDetail();
    const server = api(incident, {
      'PATCH /incidents/:id': ({ body }) => ({
        body: { ...incident, ...(body as object), updatedAt: '2026-12-03T11:00:00.000Z' },
      }),
    });
    renderApp('/incidents/INC-0001');
    await user.click(await screen.findByRole('button', { name: 'Edit summary' }));
    const box = screen.getByLabelText('Summary and symptoms');
    await user.clear(box);
    await user.type(box, 'New symptoms');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('New symptoms')).toBeInTheDocument();
    expect(server.callsTo('PATCH', `/incidents/${incident.id}`)[0]!.body).toEqual({
      summary: 'New symptoms',
    });
  });

  it('TC-4.6-02 no edit controls without canEdit', async () => {
    api(makeIncidentDetail({ viewer: NO_RIGHTS }));
    renderApp('/incidents/INC-0001');
    await screen.findByRole('heading', { name: 'Summary' });
    expect(screen.queryByRole('button', { name: 'Edit summary' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit services' })).not.toBeInTheDocument();
  });

  it('TC-4.6-03 HTML in the summary is shown as literal text', async () => {
    api(makeIncidentDetail({ summary: 'Look: <b>x</b>' }));
    renderApp('/incidents/INC-0001');
    expect(await screen.findByText('Look: <b>x</b>')).toBeInTheDocument();
    expect(document.querySelector('b')).toBeNull();
  });
});

describe('services panel', () => {
  const linked = makeIncidentDetail({
    services: [
      { id: A.id, name: A.name, isActive: true },
      { id: OLD.id, name: OLD.name, isActive: false },
    ],
  });

  it('TC-4.6-04 removing one service and adding another sends the full new list', async () => {
    const user = userEvent.setup();
    const server = api(makeIncidentDetail({ services: [{ id: A.id, name: A.name, isActive: true }] }), {
      'PUT /incidents/:id/services': () => ({ body: makeIncidentDetail() }),
    });
    renderApp('/incidents/INC-0001');
    await user.click(await screen.findByRole('button', { name: 'Edit services' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('checkbox', { name: 'Payments Gateway' }));
    await user.click(within(dialog).getByRole('button', { name: 'Remove Checkout API' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(server.calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(server.calls.find((c) => c.method === 'PUT')!.body).toEqual({ serviceIds: [B.id] });
  });

  it('TC-4.6-05 archived services are not offered, but a linked one stays selected with its tag', async () => {
    const user = userEvent.setup();
    api(linked);
    renderApp('/incidents/INC-0001');
    await user.click(await screen.findByRole('button', { name: 'Edit services' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('checkbox', { name: 'Payments Gateway' });
    expect(within(dialog).queryByRole('checkbox', { name: 'Legacy Reports' })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('list', { name: 'Selected services' })).toHaveTextContent(
      'Legacy Reports(archived)',
    );
  });
});

describe('timeline list', () => {
  it('TC-4.6-06 shows local time, the actor or "System", and the formatted text', async () => {
    const entries = [
      makeTimelineEntry({ id: '1', type: 'SEVERITY_CHANGED', details: { from: 'SEV3', to: 'SEV2' } }),
      makeTimelineEntry({
        id: '2',
        type: 'STATUS_CHANGED',
        actor: null,
        occurredAt: '2026-12-03T11:00:00.000Z',
        details: { from: 'INVESTIGATING', to: 'IDENTIFIED', isRegression: false },
      }),
    ];
    api(makeIncidentDetail(), { 'GET /incidents/:id/timeline': () => ({ body: page(entries) }) });
    renderApp('/incidents/INC-0001');
    expect(await screen.findByText('Severity changed from SEV3 to SEV2')).toBeInTheDocument();
    expect(screen.getByText('Status changed from Investigating to Identified')).toBeInTheDocument();
    expect(screen.getByText('System')).toBeInTheDocument();
    expect(screen.getAllByText('Ida IC').length).toBeGreaterThan(0);
    expect(screen.getByText(new Date('2026-12-03T10:05:00.000Z').toLocaleString())).toBeInTheDocument();
  });
});
