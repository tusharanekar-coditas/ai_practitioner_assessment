import { QueryClientProvider, focusManager } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeAction, page } from '@/test/incident-fixtures';
import { errorResponse, mockApi } from '@/test/mock-api';
import { createTestQueryClient } from '@/test/render';
import { ApiError } from '@/lib/api';
import { DEFAULT_MY_FILTERS } from '../api';
import { ACTION_ERROR_MESSAGES, actionErrorMessage } from '../errorMessages';
import { refOf, useChangeActionStatus, useCreateAction, useUpdateAction } from '../hooks/useActionMutations';
import { useIncidentActions } from '../hooks/useIncidentActions';
import { useMyActions } from '../hooks/useMyActions';
import { formatDueDate, localToday } from '../localToday';

const INC = 'aaaaaaaa-0000-4000-8000-000000000001';

function wrapperFor(client = createTestQueryClient()) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

describe('useIncidentActions', () => {
  it('TC-3.1-01 reads pageSize=100 under the actions key', async () => {
    const items = [makeAction(), makeAction({ type: 'FOLLOW_UP' })];
    const server = mockApi({ 'GET /incidents/:id/action-items': () => ({ body: page(items) }) });
    const { client, wrapper } = wrapperFor();
    const { result } = renderHook(() => useIncidentActions(INC), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(items);
    expect(server.calls[0]!.path).toBe(`/incidents/${INC}/action-items`);
    expect(server.calls[0]!.query.get('pageSize')).toBe('100');
    expect(client.getQueryData(['incidents', 'detail', INC, 'actions'])).toBeDefined();
  });
});

describe('useMyActions', () => {
  it('TC-3.1-02 uses the my actions key with the filters and refetches on window focus', async () => {
    const server = mockApi({ 'GET /me/action-items': () => ({ body: page([makeAction()]) }) });
    const { client, wrapper } = wrapperFor();
    const { result } = renderHook(() => useMyActions(DEFAULT_MY_FILTERS), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(client.getQueryData(['actions', 'mine', DEFAULT_MY_FILTERS])).toBeDefined();
    const query = server.calls[0]!.query;
    expect(query.get('status')).toBe('OPEN,IN_PROGRESS');
    expect(query.get('sort')).toBe('dueDate');
    expect(query.get('order')).toBe('asc');
    expect(query.has('dueBefore')).toBe(false);
    const observer = client.getQueryCache().find({ queryKey: ['actions', 'mine', DEFAULT_MY_FILTERS] })
      ?.observers[0];
    expect(observer?.options.refetchOnWindowFocus).toBe(true);
    // Leaving and coming back to the window refetches the stale query.
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => expect(server.callsTo('GET', '/me/action-items').length).toBeGreaterThanOrEqual(2));
  });

  it('sends status=ALL, the type and dueBefore = local today for "Overdue only"', async () => {
    const server = mockApi({ 'GET /me/action-items': () => ({ body: page([]) }) });
    const { wrapper } = wrapperFor();
    const filters = {
      ...DEFAULT_MY_FILTERS,
      status: 'ALL' as const,
      type: 'FOLLOW_UP' as const,
      overdueOnly: true,
    };
    const { result } = renderHook(() => useMyActions(filters), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const query = server.calls[0]!.query;
    expect(query.get('status')).toBe('ALL');
    expect(query.get('type')).toBe('FOLLOW_UP');
    expect(query.get('dueBefore')).toBe(localToday());
  });
});

describe('action mutations', () => {
  const action = makeAction({ incident: { ...makeAction().incident, id: INC } });
  const handlers = {
    'POST /incidents/:id/action-items': () => ({ status: 201, body: action }),
    'PATCH /action-items/:id': () => ({ body: action }),
    'POST /action-items/:id/status': () => ({ body: action }),
  };

  it('TC-3.1-03 a success invalidates the incident actions, My actions (prefix) and the timeline', async () => {
    mockApi(handlers);
    const { client, wrapper } = wrapperFor();
    const spy = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useCreateAction(INC), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ title: 'x', type: 'MITIGATION', ownerId: action.owner.id });
    });
    const keys = spy.mock.calls.map((c) => c[0]?.queryKey);
    expect(keys).toContainEqual(['incidents', 'detail', INC, 'actions']);
    expect(keys).toContainEqual(['actions', 'mine']);
    expect(keys).toContainEqual(['incidents', 'detail', INC, 'timeline']);
    expect(keys).not.toContainEqual(['incidents', 'detail', INC, 'postmortem']);
  });

  it('TC-3.1-03 update and status change refresh the same keys', async () => {
    const server = mockApi(handlers);
    const { client, wrapper } = wrapperFor();
    const spy = vi.spyOn(client, 'invalidateQueries');
    const update = renderHook(() => useUpdateAction(), { wrapper });
    const change = renderHook(() => useChangeActionStatus(), { wrapper });
    await act(async () => {
      await update.result.current.mutateAsync({ action: refOf(action), input: { title: 'New' } });
      await change.result.current.mutateAsync({ action: refOf(action), status: 'DONE' });
    });
    expect(server.callsTo('PATCH', `/action-items/${action.id}`)[0]!.body).toEqual({ title: 'New' });
    expect(server.callsTo('POST', `/action-items/${action.id}/status`)[0]!.body).toEqual({ status: 'DONE' });
    const keys = spy.mock.calls.map((c) => c[0]?.queryKey);
    expect(keys.filter((k) => JSON.stringify(k) === JSON.stringify(['actions', 'mine']))).toHaveLength(2);
  });

  it('TC-3.1-04 a change on a postmortem follow-up also invalidates the postmortem key', async () => {
    const followUp = makeAction({
      type: 'FOLLOW_UP',
      postmortemId: '99999999-0000-4000-8000-000000000001',
      incident: { ...makeAction().incident, id: INC },
    });
    mockApi({ 'POST /action-items/:id/status': () => ({ body: followUp }) });
    const { client, wrapper } = wrapperFor();
    const spy = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useChangeActionStatus(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ action: refOf(followUp), status: 'DONE' });
    });
    expect(spy.mock.calls.map((c) => c[0]?.queryKey)).toContainEqual([
      'incidents',
      'detail',
      INC,
      'postmortem',
    ]);
  });

  it('TC-3.1-05 a 409 INCIDENT_CLOSED shows its message and refetches the same keys', async () => {
    mockApi({
      'POST /action-items/:id/status': () =>
        errorResponse(409, 'INCIDENT_CLOSED', 'Closed incidents are read-only'),
    });
    const { client, wrapper } = wrapperFor();
    const spy = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useChangeActionStatus(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ action: refOf(action), status: 'DONE' }).catch(() => undefined);
    });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(actionErrorMessage(result.current.error)).toBe(ACTION_ERROR_MESSAGES.INCIDENT_CLOSED);
    const keys = spy.mock.calls.map((c) => c[0]?.queryKey);
    expect(keys).toContainEqual(['incidents', 'detail', INC, 'actions']);
    expect(keys).toContainEqual(['actions', 'mine']);
  });

  it('a 400 INVALID_OWNER does not refetch (the dialog stays open on the same data)', async () => {
    mockApi({ 'POST /incidents/:id/action-items': () => errorResponse(400, 'INVALID_OWNER') });
    const { client, wrapper } = wrapperFor();
    const spy = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useCreateAction(INC), { wrapper });
    await act(async () => {
      await result.current
        .mutateAsync({ title: 'x', type: 'MITIGATION', ownerId: action.owner.id })
        .catch(() => undefined);
    });
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('localToday', () => {
  const originalTz = process.env.TZ;
  afterEach(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it('TC-3.1-06 is the date in the browser time zone', () => {
    const at = new Date('2026-12-03T23:30:00Z');
    process.env.TZ = 'Asia/Kolkata';
    expect(localToday(at)).toBe('2026-12-04');
    process.env.TZ = 'America/New_York';
    expect(localToday(at)).toBe('2026-12-03');
  });

  it('formatDueDate does not shift the calendar date in any time zone', () => {
    for (const tz of ['Asia/Kolkata', 'America/Los_Angeles']) {
      process.env.TZ = tz;
      expect(formatDueDate('2026-12-03')).toMatch(/3/);
      expect(formatDueDate('2026-12-03')).toMatch(/2026/);
    }
  });
});

describe('actionErrorMessage', () => {
  it('TC-3.1-07 gives plain text for each known code and a generic message for the rest', () => {
    for (const code of ['INVALID_OWNER', 'INCIDENT_CLOSED', 'FORBIDDEN', 'INVALID_TRANSITION']) {
      const message = actionErrorMessage(new ApiError(400, code, 'raw server text'));
      expect(message).toBe(ACTION_ERROR_MESSAGES[code]);
      expect(message).not.toContain('raw server text');
    }
    expect(actionErrorMessage(new ApiError(500, 'WHATEVER', 'x'))).toBe(
      'Something went wrong. Please try again.',
    );
    expect(actionErrorMessage(new Error('boom'))).toBe('Something went wrong. Please try again.');
  });
});
