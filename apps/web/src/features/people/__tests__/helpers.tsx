import type { IncidentDetail, ParticipantView, UserDetail } from '@im/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { makeIncidentDetail, makeParticipant, page } from '@/test/incident-fixtures';
import type { MockHandler } from '@/test/mock-api';
import { makeUser, mockApi } from '@/test/mock-api';
import { createTestQueryClient } from '@/test/render';
import { PeoplePanel } from '../PeoplePanel';

export const INCIDENT_ID = 'aaaaaaaa-0000-4000-8000-000000000001';

export interface PanelSetup {
  /** The logged-in user. Default: an active Member who is not a participant. */
  me?: UserDetail;
  incident?: IncidentDetail;
  people?: ParticipantView[];
  handlers?: Record<string, MockHandler>;
}

/** Renders the People panel with a mocked API: `GET /auth/me`, the participants list and anything in `handlers`. */
export function renderPanel(setup: PanelSetup = {}) {
  const me = setup.me ?? makeUser({ id: 'bbbbbbbb-0000-4000-8000-0000000000ff', name: 'Me Member' });
  const incident = setup.incident ?? makeIncidentDetail({ id: INCIDENT_ID });
  let people = setup.people ?? [];
  const server = mockApi({
    'GET /auth/me': () => ({ body: me }),
    'GET /incidents/:id/participants': () => ({ body: page(people) }),
    ...setup.handlers,
  });
  const queryClient = createTestQueryClient();
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <PeoplePanel incident={incident} />
    </QueryClientProvider>,
  );
  return {
    ...utils,
    server,
    queryClient,
    me,
    incident,
    /** Replaces what the next participants fetch returns. */
    setPeople: (next: ParticipantView[]) => {
      people = next;
    },
  };
}

/** The logged-in user as a participant row. */
export const asParticipant = (me: UserDetail, role: ParticipantView['role']) =>
  makeParticipant({ userId: me.id, name: me.name, email: me.email, role });
