import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { makeIncidentSummary, makeService, page } from '@/test/incident-fixtures';
import { makeUser, mockApi } from '@/test/mock-api';
import { renderApp } from '@/test/render';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() }, Toaster: () => null }));

const OLD = makeService({
  id: '55555555-0000-4000-8000-000000000009',
  name: 'Legacy Reports',
  isActive: false,
});

function api(total = 1) {
  return mockApi({
    'GET /auth/me': () => ({ body: makeUser() }),
    'GET /services': () => ({ body: page([makeService(), OLD]) }),
    'GET /incidents': () => ({
      body: page(
        [
          makeIncidentSummary({
            number: 'INC-0042',
            title: 'Checkout is failing',
            createdAt: '2026-12-03T10:00:00.000Z',
            resolvedAt: '2026-12-03T12:05:00.000Z',
            status: 'RESOLVED',
            isActive: false,
            services: [{ id: OLD.id, name: 'Legacy Reports', isActive: false }],
          }),
        ],
        { total, pageSize: 20 },
      ),
    }),
  });
}

describe('IncidentListPage', () => {
  it('TC-4.3-01 shows number, title, severity, status, services, commander, local created time and duration', async () => {
    api();
    renderApp('/incidents');
    const row = await screen.findByTestId('incident-row-INC-0042');
    const cells = within(row).getAllByRole('cell');
    expect(cells).toHaveLength(8);
    expect(cells[0]).toHaveTextContent('INC-0042');
    expect(cells[1]).toHaveTextContent('Checkout is failing');
    expect(cells[2]).toHaveTextContent('SEV2');
    expect(cells[3]).toHaveTextContent('Resolved');
    expect(cells[5]).toHaveTextContent('Ida IC');
    expect(cells[6]).toHaveTextContent(new Date('2026-12-03T10:00:00.000Z').toLocaleString());
    expect(cells[7]).toHaveTextContent('2h 5m');
  });

  it('TC-4.3-02 choosing status and severity updates the URL and the request', async () => {
    const user = userEvent.setup();
    const server = api();
    const { getUrl } = renderApp('/incidents');
    await screen.findByTestId('incident-row-INC-0042');
    await user.click(screen.getByRole('checkbox', { name: 'Resolved' }));
    await user.click(screen.getByRole('checkbox', { name: 'SEV1' }));
    expect(getUrl()).toBe('/incidents?status=RESOLVED&severity=SEV1');
    const last = server.callsTo('GET', '/incidents').at(-1)!;
    expect(last.query.getAll('status')).toEqual(['RESOLVED']);
    expect(last.query.getAll('severity')).toEqual(['SEV1']);
  });

  it('TC-4.3-03 filters are pre-selected from the URL', async () => {
    const server = api();
    renderApp('/incidents?severity=SEV1&sort=createdAt:asc');
    await screen.findByTestId('incident-row-INC-0042');
    expect(screen.getByRole('checkbox', { name: 'SEV1' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'SEV2' })).not.toBeChecked();
    expect(screen.getByLabelText('Sort')).toHaveValue('createdAt:asc');
    const first = server.callsTo('GET', '/incidents')[0]!;
    expect(first.query.get('sort')).toBe('createdAt:asc');
    expect(first.query.getAll('severity')).toEqual(['SEV1']);
  });

  it('TC-4.3-04 an archived service carries an "archived" tag', async () => {
    api();
    renderApp('/incidents');
    const row = await screen.findByTestId('incident-row-INC-0042');
    expect(within(row).getByText('(archived)')).toBeInTheDocument();
  });

  it('TC-4.3-05 Next puts page=2 in the URL and the request', async () => {
    const user = userEvent.setup();
    const server = api(45);
    const { getUrl } = renderApp('/incidents');
    await screen.findByTestId('incident-row-INC-0042');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(getUrl()).toBe('/incidents?page=2');
    expect(server.callsTo('GET', '/incidents').at(-1)!.query.get('page')).toBe('2');
  });

  it('ignores an invalid URL query instead of breaking', async () => {
    api();
    renderApp('/incidents?status=OPEN&page=abc');
    expect(await screen.findByTestId('incident-row-INC-0042')).toBeInTheDocument();
  });
});
