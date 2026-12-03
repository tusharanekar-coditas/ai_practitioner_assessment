import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api';
import { incidentKeys } from '@/features/incidents/hooks/keys';
import { makeParticipant, page } from '@/test/incident-fixtures';
import { errorResponse, mockApi } from '@/test/mock-api';
import { createTestQueryClient } from '@/test/render';
import { PEOPLE_ERROR_MESSAGES, peopleErrorMessage } from '../errorMessages';
import { groupParticipants } from '../groupParticipants';
import {
  useAddParticipant,
  useChangeRole,
  useHandoff,
  useJoin,
  useLeave,
  useRemoveParticipant,
} from '../hooks/useParticipantMutations';
import { useParticipants } from '../hooks/useParticipants';

const INC = 'aaaaaaaa-0000-4000-8000-000000000001';
const NUMBER = 'INC-0001';
const USER = 'dddddddd-0000-4000-8000-0000000000aa';

function wrapperFor(client = createTestQueryClient()) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

describe('groupParticipants', () => {
  it('TC-2.1-01 groups in role order, counts Responders and Observers, marks empty groups', () => {
    const ic = makeParticipant({ role: 'COMMANDER', name: 'Ida' });
    const late = makeParticipant({ role: 'RESPONDER', roleSince: '2026-12-03T12:00:00.000Z' });
    const early = makeParticipant({ role: 'RESPONDER', roleSince: '2026-12-03T09:00:00.000Z' });
    const groups = groupParticipants([late, ic, early]);
    expect(groups.map((g) => g.heading)).toEqual([
      'Commander',
      'Comms Lead',
      'Responders (2)',
      'Observers (0)',
    ]);
    expect(groups.map((g) => g.isEmpty)).toEqual([false, true, false, true]);
    expect(groups[2]!.participants).toEqual([early, late]);
  });
});

describe('useParticipants', () => {
  it('TC-2.1-02 calls GET participants with pageSize=100 under the participants key', async () => {
    const people = [makeParticipant({ role: 'COMMANDER' })];
    const server = mockApi({ 'GET /incidents/:id/participants': () => ({ body: page(people) }) });
    const { client, wrapper } = wrapperFor();
    const { result } = renderHook(() => useParticipants(INC), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(people);
    expect(server.calls[0]!.path).toBe(`/incidents/${INC}/participants`);
    expect(server.calls[0]!.query.get('pageSize')).toBe('100');
    expect(client.getQueryData(['incidents', 'detail', INC, 'participants'])).toBeDefined();
    expect(incidentKeys.participants(INC)).toEqual(['incidents', 'detail', INC, 'participants']);
  });
});

describe('people mutations', () => {
  const ok = () => ({ body: makeParticipant() });
  const handlers = {
    'POST /incidents/:id/participants/me': ok,
    'DELETE /incidents/:id/participants/me': () => ({ status: 204 }),
    'POST /incidents/:id/participants': ok,
    'PATCH /incidents/:id/participants/:userId': ok,
    'DELETE /incidents/:id/participants/:userId': () => ({ status: 204 }),
    'POST /incidents/:id/commander': () => ({
      body: { commander: makeParticipant(), formerCommander: makeParticipant() },
    }),
  };

  function spyOnInvalidations(client: ReturnType<typeof createTestQueryClient>) {
    const keys: unknown[][] = [];
    const original = client.invalidateQueries.bind(client);
    client.invalidateQueries = ((filters: { queryKey?: unknown[] }) => {
      keys.push(filters.queryKey ?? []);
      return original(filters as never);
    }) as typeof client.invalidateQueries;
    return keys;
  }

  it('TC-2.1-03 join, leave, add, change role and remove each invalidate the participants key only', async () => {
    mockApi(handlers);
    const { client, wrapper } = wrapperFor();
    const keys = spyOnInvalidations(client);
    const join = renderHook(() => useJoin(INC), { wrapper });
    const leave = renderHook(() => useLeave(INC), { wrapper });
    const add = renderHook(() => useAddParticipant(INC), { wrapper });
    const change = renderHook(() => useChangeRole(INC), { wrapper });
    const remove = renderHook(() => useRemoveParticipant(INC), { wrapper });

    await act(() => join.result.current.mutateAsync('OBSERVER'));
    await act(() => leave.result.current.mutateAsync());
    await act(() => add.result.current.mutateAsync({ userId: USER, role: 'RESPONDER' }));
    await act(() => change.result.current.mutateAsync({ userId: USER, role: 'OBSERVER' }));
    await act(() => remove.result.current.mutateAsync(USER));

    expect(keys).toHaveLength(5);
    for (const key of keys) expect(key).toEqual(['incidents', 'detail', INC, 'participants']);
  });

  it('TC-2.1-04 a hand-off invalidates participants, the incident detail and the list prefix', async () => {
    mockApi(handlers);
    const { client, wrapper } = wrapperFor();
    const keys = spyOnInvalidations(client);
    const handoff = renderHook(() => useHandoff({ id: INC, number: NUMBER }), { wrapper });
    await act(() => handoff.result.current.mutateAsync({ userId: USER, formerCommanderRole: 'RESPONDER' }));
    expect(keys).toContainEqual(['incidents', 'detail', INC, 'participants']);
    expect(keys).toContainEqual(['incidents', 'detail', INC]);
    expect(keys).toContainEqual(['incidents', 'detail', NUMBER]);
    expect(keys).toContainEqual(['incidents', 'list']);
  });

  it('TC-2.1-06 CONCURRENT_UPDATE shows the message and refetches the participants', async () => {
    let fetches = 0;
    mockApi({
      'GET /incidents/:id/participants': () => {
        fetches += 1;
        return { body: page([makeParticipant()]) };
      },
      'POST /incidents/:id/participants/me': () => errorResponse(409, 'CONCURRENT_UPDATE'),
    });
    const { wrapper } = wrapperFor();
    const list = renderHook(() => useParticipants(INC), { wrapper });
    await waitFor(() => expect(list.result.current.isSuccess).toBe(true));
    const join = renderHook(() => useJoin(INC), { wrapper });
    let error: unknown;
    await act(async () => {
      await join.result.current.mutateAsync('RESPONDER').catch((e: unknown) => {
        error = e;
      });
    });
    expect(error).toBeInstanceOf(ApiError);
    expect(peopleErrorMessage(error)).toBe(PEOPLE_ERROR_MESSAGES.CONCURRENT_UPDATE);
    await waitFor(() => expect(fetches).toBe(2));
  });
});

describe('peopleErrorMessage', () => {
  it('TC-2.1-05 every code of spec 7.2 and INCIDENT_CLOSED has a plain message', () => {
    const codes = [
      'PARTICIPANT_NOT_FOUND',
      'ALREADY_PARTICIPANT',
      'COMMS_LEAD_TAKEN',
      'COMMANDER_MUST_HAND_OFF',
      'ALREADY_COMMANDER',
      'USER_INACTIVE',
      'CONCURRENT_UPDATE',
      'INCIDENT_CLOSED',
    ];
    for (const code of codes) {
      const message = peopleErrorMessage(new ApiError(409, code, 'raw server text'));
      expect(message).not.toBe('Something went wrong. Please try again.');
      expect(message).not.toContain('raw server text');
    }
    expect(peopleErrorMessage(new ApiError(409, 'COMMS_LEAD_TAKEN', 'x'))).toBe(
      'This incident already has a Comms Lead. Change their role first.',
    );
    expect(peopleErrorMessage(new Error('boom'))).toBe('Something went wrong. Please try again.');
  });
});
