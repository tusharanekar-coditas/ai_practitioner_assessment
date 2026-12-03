import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IC_VIEWER, NO_RIGHTS, makeIncidentDetail, page } from '@/test/incident-fixtures';
import { errorResponse, makeUser, mockApi, type MockHandler } from '@/test/mock-api';
import { renderApp } from '@/test/render';
import { resetIncidentSlots } from '../slots';

const toastError = vi.fn();
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: (m: string) => toastError(m) },
  Toaster: () => null,
}));

afterEach(() => {
  resetIncidentSlots();
  toastError.mockClear();
});

function api(incident = makeIncidentDetail(), overrides: Record<string, MockHandler> = {}) {
  return mockApi({
    'GET /auth/me': () => ({ body: makeUser() }),
    'GET /incidents/:ref': () => ({ body: incident }),
    'GET /incidents/:id/timeline': () => ({ body: page([]) }),
    'GET /services': () => ({ body: page([]) }),
    ...overrides,
  });
}

describe('IncidentDetailPage header', () => {
  it('TC-4.5-01 shows number, title, severity, status, IC and duration', async () => {
    api(
      makeIncidentDetail({
        resolvedAt: '2026-12-03T12:05:00.000Z',
        status: 'RESOLVED',
        createdAt: '2026-12-03T10:00:00.000Z',
      }),
    );
    renderApp('/incidents/INC-0001');
    expect(await screen.findByRole('heading', { name: 'Checkout is failing' })).toBeInTheDocument();
    const header = screen.getByTestId('incident-header');
    expect(header).toHaveTextContent('INC-0001');
    expect(header).toHaveTextContent('SEV2');
    expect(header).toHaveTextContent('Resolved');
    expect(header).toHaveTextContent(/Incident Commander:\s*Ida IC/);
    expect(header).toHaveTextContent(/Duration:\s*2h 5m/);
  });

  it('TC-4.5-02 no controls when the viewer has no rights', async () => {
    api(makeIncidentDetail({ viewer: NO_RIGHTS }));
    renderApp('/incidents/INC-0001');
    await screen.findByRole('heading', { name: 'Checkout is failing' });
    expect(screen.queryByLabelText('Change status')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change severity' })).not.toBeInTheDocument();
  });

  it('TC-4.5-03 the IC on MONITORING sees exactly Resolved and Identified in the status menu', async () => {
    api();
    renderApp('/incidents/INC-0001');
    const select = await screen.findByLabelText('Change status');
    const options = within(select)
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(options).toEqual(['Choose…', 'Resolved', 'Identified']);
  });

  it('TC-4.5-04 picking Closed asks for confirmation before any request', async () => {
    const user = userEvent.setup();
    const resolved = makeIncidentDetail({
      status: 'RESOLVED',
      severity: 'SEV4',
      viewer: { ...IC_VIEWER, allowedNextStatuses: ['CLOSED', 'MONITORING'] },
    });
    const server = api(resolved, {
      'POST /incidents/:id/status': () => ({ body: { ...resolved, status: 'CLOSED', viewer: NO_RIGHTS } }),
    });
    renderApp('/incidents/INC-0001');
    await user.selectOptions(await screen.findByLabelText('Change status'), 'CLOSED');
    await user.click(screen.getByRole('button', { name: 'Change status' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Close INC-0001?');
    expect(server.callsTo('POST', `/incidents/${resolved.id}/status`)).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Close incident' }));
    expect(await screen.findByText(/Closed, read-only/)).toBeInTheDocument();
    expect(server.callsTo('POST', `/incidents/${resolved.id}/status`)[0]!.body).toEqual({ status: 'CLOSED' });
  });

  it('TC-4.5-05 POSTMORTEM_REQUIRED shows a message with a link to the postmortem; status stays', async () => {
    const user = userEvent.setup();
    const resolved = makeIncidentDetail({
      status: 'RESOLVED',
      severity: 'SEV1',
      viewer: { ...IC_VIEWER, allowedNextStatuses: ['CLOSED', 'MONITORING'] },
    });
    api(resolved, {
      'POST /incidents/:id/status': () =>
        errorResponse(409, 'POSTMORTEM_REQUIRED', 'x', { severity: 'SEV1', postmortemStatus: null }),
    });
    renderApp('/incidents/INC-0001');
    await user.selectOptions(await screen.findByLabelText('Change status'), 'CLOSED');
    await user.click(screen.getByRole('button', { name: 'Change status' }));
    await user.click(await screen.findByRole('button', { name: 'Close incident' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/postmortem is published/);
    expect(within(alert).getByRole('link', { name: 'Go to the postmortem' })).toHaveAttribute(
      'href',
      '/incidents/INC-0001/postmortem',
    );
    expect(screen.getAllByText('Resolved').length).toBeGreaterThan(0);
  });

  it('TC-4.5-06 INVALID_TRANSITION shows a message and refetches the incident', async () => {
    const user = userEvent.setup();
    const server = api(makeIncidentDetail(), {
      'POST /incidents/:id/status': () =>
        errorResponse(409, 'INVALID_TRANSITION', 'x', { from: 'MONITORING', to: 'RESOLVED', allowed: [] }),
    });
    renderApp('/incidents/INC-0001');
    await user.selectOptions(await screen.findByLabelText('Change status'), 'RESOLVED');
    await user.click(screen.getByRole('button', { name: 'Change status' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/not allowed/);
    expect(toastError).toHaveBeenCalled();
    await vi.waitFor(() => expect(server.callsTo('GET', '/incidents/INC-0001').length).toBeGreaterThan(1));
  });

  it('TC-4.5-07 a CLOSED incident shows the read-only banner and no controls', async () => {
    api(makeIncidentDetail({ status: 'CLOSED', viewer: { ...NO_RIGHTS, role: 'COMMANDER' } }));
    renderApp('/incidents/INC-0001');
    expect(await screen.findByText(/Closed, read-only/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Change status')).not.toBeInTheDocument();
  });

  it('TC-4.5-08 a severity change sends the note', async () => {
    const user = userEvent.setup();
    const server = api(makeIncidentDetail(), {
      'POST /incidents/:id/severity': () => ({ body: makeIncidentDetail({ severity: 'SEV1' }) }),
    });
    renderApp('/incidents/INC-0001');
    await user.selectOptions(await screen.findByLabelText('Severity'), 'SEV1');
    await user.type(screen.getByLabelText('Severity note (optional)'), 'customer reports');
    await user.click(screen.getByRole('button', { name: 'Change severity' }));
    await vi.waitFor(() => expect(server.calls.some((c) => c.path.endsWith('/severity'))).toBe(true));
    const call = server.calls.find((c) => c.path.endsWith('/severity'))!;
    expect(call.body).toEqual({ severity: 'SEV1', note: 'customer reports' });
  });

  it('TC-4.5-09 with nothing in the people slot, the IC is shown from the incident', async () => {
    api();
    renderApp('/incidents/INC-0001');
    expect(await screen.findByText('Incident Commander: Ida IC', { selector: 'p' })).toBeInTheDocument();
  });

  it('TC-4.5-10 an unknown incident shows "Incident not found"', async () => {
    mockApi({
      'GET /auth/me': () => ({ body: makeUser() }),
      'GET /incidents/:ref': () => errorResponse(404, 'NOT_FOUND'),
    });
    renderApp('/incidents/INC-9999');
    expect(await screen.findByRole('heading', { name: 'Incident not found' })).toBeInTheDocument();
  });
});
