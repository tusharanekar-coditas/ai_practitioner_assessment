import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { makeIncidentDetail, makeService, page } from '@/test/incident-fixtures';
import { errorResponse, makeUser, mockApi, type MockHandler } from '@/test/mock-api';
import { renderApp } from '@/test/render';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() }, Toaster: () => null }));

const A = makeService({ id: '55555555-0000-4000-8000-00000000000a', name: 'Checkout API' });
const B = makeService({ id: '55555555-0000-4000-8000-00000000000b', name: 'Payments Gateway' });

function api(
  overrides: Record<string, MockHandler> = {},
  role: 'ADMIN' | 'MEMBER' = 'MEMBER',
  services = [A, B],
) {
  return mockApi({
    'GET /auth/me': () => ({ body: makeUser({ appRole: role }) }),
    'GET /services': () => ({ body: page(services) }),
    'POST /incidents': () => ({ status: 201, body: makeIncidentDetail({ number: 'INC-0007' }) }),
    'GET /incidents/:ref': () => ({ body: makeIncidentDetail({ number: 'INC-0007' }) }),
    ...overrides,
  });
}

async function fillForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText('Title'), 'Checkout down');
  await user.click(screen.getByRole('radio', { name: /SEV2/ }));
  await user.type(screen.getByLabelText('Summary and symptoms'), 'Payments fail');
  await user.click(await screen.findByRole('checkbox', { name: 'Checkout API' }));
  await user.click(screen.getByRole('checkbox', { name: 'Payments Gateway' }));
}

describe('DeclareIncidentPage', () => {
  it('TC-4.4-01 submits the values and goes to the new incident', async () => {
    const user = userEvent.setup();
    const server = api();
    const { getUrl } = renderApp('/incidents/new');
    await fillForm(user);
    await user.click(screen.getByRole('button', { name: 'Declare incident' }));
    await waitFor(() => expect(getUrl()).toBe('/incidents/INC-0007'));
    expect(server.callsTo('POST', '/incidents')[0]!.body).toEqual({
      title: 'Checkout down',
      severity: 'SEV2',
      summary: 'Payments fail',
      serviceIds: [A.id, B.id],
    });
  });

  it('TC-4.4-02 the button is disabled while sending and only one request goes out', async () => {
    const user = userEvent.setup();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const server = api({
      'POST /incidents': async () => {
        await gate;
        return { status: 201, body: makeIncidentDetail({ number: 'INC-0007' }) };
      },
    });
    renderApp('/incidents/new');
    await fillForm(user);
    await user.click(screen.getByRole('button', { name: 'Declare incident' }));
    const button = await screen.findByRole('button', { name: 'Declaring…' });
    expect(button).toBeDisabled();
    await user.click(button);
    release();
    await waitFor(() => expect(server.callsTo('POST', '/incidents')).toHaveLength(1));
  });

  it('TC-4.4-03 an empty title and no service show field errors and send nothing', async () => {
    const user = userEvent.setup();
    const server = api();
    renderApp('/incidents/new');
    await user.click(await screen.findByRole('button', { name: 'Declare incident' }));
    expect(await screen.findByText('Title is required')).toBeInTheDocument();
    expect(screen.getByText('Pick at least one service')).toBeInTheDocument();
    expect(screen.getByText('Choose a severity')).toBeInTheDocument();
    expect(server.callsTo('POST', '/incidents')).toHaveLength(0);
  });

  it('TC-4.4-04 each severity option shows its meaning', async () => {
    api();
    renderApp('/incidents/new');
    await screen.findByLabelText('Title');
    expect(screen.getByText(/full outage or data loss/)).toBeInTheDocument();
    expect(screen.getByText(/cosmetic or internal-only/)).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(4);
  });

  it('TC-4.4-05 INVALID_SERVICE shows on the services field and keeps the values', async () => {
    const user = userEvent.setup();
    api({ 'POST /incidents': () => errorResponse(400, 'INVALID_SERVICE', 'bad', { serviceIds: [A.id] }) });
    renderApp('/incidents/new');
    await fillForm(user);
    await user.click(screen.getByRole('button', { name: 'Declare incident' }));
    expect(await screen.findByText(/unknown or archived/)).toBeInTheDocument();
    expect(screen.getByLabelText('Title')).toHaveValue('Checkout down');
    expect(screen.getByRole('checkbox', { name: 'Checkout API' })).toBeChecked();
  });

  it('TC-4.4-06 an empty catalog shows a message; Admins get a link to the services page', async () => {
    api({}, 'MEMBER', []);
    const member = renderApp('/incidents/new');
    expect(await screen.findByText(/no services in the catalog/)).toBeInTheDocument();
    expect(screen.getByText(/Ask an Admin/)).toBeInTheDocument();
    member.unmount();

    api({}, 'ADMIN', []);
    renderApp('/incidents/new');
    expect(await screen.findByRole('link', { name: 'Add a service' })).toHaveAttribute(
      'href',
      '/admin/services',
    );
  });
});
