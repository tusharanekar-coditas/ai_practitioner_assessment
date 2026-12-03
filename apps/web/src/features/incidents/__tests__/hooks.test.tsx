import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi } from '@/test/mock-api';
import { createTestQueryClient } from '@/test/render';
import { IC_VIEWER, makeIncidentDetail, page, makeIncidentSummary } from '@/test/incident-fixtures';
import { DEFAULT_INCIDENT_FILTERS } from '../api';
import { useChangeStatus, useDeclareIncident } from '../hooks/useIncidentMutations';
import { useIncidents } from '../hooks/useIncidents';
import { incidentKeys } from '../hooks/keys';
import { registerStatusChangeHook, resetIncidentSlots } from '../slots';

afterEach(resetIncidentSlots);

function wrapperFor(client = createTestQueryClient()) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

describe('incident hooks', () => {
  it('TC-4.1-01 useIncidents sends repeated params and caches under the list key', async () => {
    const server = mockApi({ 'GET /incidents': () => ({ body: page([makeIncidentSummary()]) }) });
    const { client, wrapper } = wrapperFor();
    const filters = {
      ...DEFAULT_INCIDENT_FILTERS,
      status: ['RESOLVED', 'CLOSED'] as const,
      severity: ['SEV1'] as const,
    };
    const { result } = renderHook(
      () => useIncidents({ ...filters, status: [...filters.status], severity: [...filters.severity] }),
      {
        wrapper,
      },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const call = server.calls[0]!;
    expect(call.query.getAll('status')).toEqual(['RESOLVED', 'CLOSED']);
    expect(call.query.getAll('severity')).toEqual(['SEV1']);
    expect(
      client.getQueryData(
        incidentKeys.list({
          ...DEFAULT_INCIDENT_FILTERS,
          status: ['RESOLVED', 'CLOSED'],
          severity: ['SEV1'],
        }),
      ),
    ).toBeDefined();
  });

  it('TC-4.1-02 useChangeStatus writes the detail under number and id and invalidates list, timeline, dashboard', async () => {
    const before = makeIncidentDetail({ status: 'MONITORING' });
    const after = makeIncidentDetail({ status: 'RESOLVED', viewer: IC_VIEWER });
    mockApi({ 'POST /incidents/:id/status': () => ({ body: after }) });
    const { client, wrapper } = wrapperFor();
    const spy = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useChangeStatus(), { wrapper });
    await act(() => result.current.mutateAsync({ incident: before, status: 'RESOLVED' }));
    expect(client.getQueryData(incidentKeys.detail(after.number))).toEqual(after);
    expect(client.getQueryData(incidentKeys.detail(after.id))).toEqual(after);
    const keys = spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    expect(keys).toContain(JSON.stringify(['incidents', 'list']));
    expect(keys).toContain(JSON.stringify(['incidents', 'detail', after.id, 'timeline']));
    expect(keys).toContain(JSON.stringify(['dashboard']));
  });

  it('TC-4.1-03 useDeclareIncident invalidates the lists and the dashboard', async () => {
    mockApi({ 'POST /incidents': () => ({ status: 201, body: makeIncidentDetail() }) });
    const { client, wrapper } = wrapperFor();
    const spy = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useDeclareIncident(), { wrapper });
    await act(() =>
      result.current.mutateAsync({ title: 't', severity: 'SEV3', summary: 's', serviceIds: ['x'] }),
    );
    const keys = spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    expect(keys).toContain(JSON.stringify(['incidents', 'list']));
    expect(keys).toContain(JSON.stringify(['dashboard']));
  });

  it('TC-4.1-05 a registered status-change hook runs once with { incident, from, to }', async () => {
    const hook = vi.fn();
    registerStatusChangeHook(hook);
    const before = makeIncidentDetail({ status: 'MONITORING' });
    const after = makeIncidentDetail({ status: 'RESOLVED' });
    mockApi({ 'POST /incidents/:id/status': () => ({ body: after }) });
    const { wrapper } = wrapperFor();
    const { result } = renderHook(() => useChangeStatus(), { wrapper });
    await act(() => result.current.mutateAsync({ incident: before, status: 'RESOLVED' }));
    expect(hook).toHaveBeenCalledTimes(1);
    expect(hook).toHaveBeenCalledWith({ incident: after, from: 'MONITORING', to: 'RESOLVED' });
  });
});
