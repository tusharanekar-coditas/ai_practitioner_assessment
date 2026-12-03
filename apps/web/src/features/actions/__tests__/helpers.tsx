import type { ActionItemView, IncidentDetail, UserDetail } from '@im/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { makeIncidentDetail, makeParticipant, page } from '@/test/incident-fixtures';
import type { MockHandler } from '@/test/mock-api';
import { makeUser, mockApi } from '@/test/mock-api';
import { createTestQueryClient } from '@/test/render';
import { ActionsPanel } from '../ActionsPanel';

export const INCIDENT_ID = 'aaaaaaaa-0000-4000-8000-000000000001';

export interface PanelSetup {
  /** The logged-in user. Default: an active Member who is not a participant. */
  me?: UserDetail;
  /** The viewer's incident role. Default: not a participant. */
  role?: 'COMMANDER' | 'COMMS_LEAD' | 'RESPONDER' | 'OBSERVER' | null;
  incident?: IncidentDetail;
  actions?: ActionItemView[];
  handlers?: Record<string, MockHandler>;
}

/** Renders the Actions panel with a mocked API: `GET /auth/me`, the participants, the actions and anything in `handlers`. */
export function renderPanel(setup: PanelSetup = {}) {
  const me = setup.me ?? makeUser({ id: 'bbbbbbbb-0000-4000-8000-0000000000ff', name: 'Me Member' });
  const incident = setup.incident ?? makeIncidentDetail({ id: INCIDENT_ID });
  let actions = setup.actions ?? [];
  const participants = setup.role
    ? [makeParticipant({ userId: me.id, name: me.name, email: me.email, role: setup.role })]
    : [];
  const server = mockApi({
    'GET /auth/me': () => ({ body: me }),
    'GET /incidents/:id/participants': () => ({ body: page(participants) }),
    'GET /incidents/:id/action-items': () => ({ body: page(actions) }),
    ...setup.handlers,
  });
  const queryClient = createTestQueryClient();
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <ActionsPanel incident={incident} />
    </QueryClientProvider>,
  );
  return {
    ...utils,
    server,
    queryClient,
    me,
    incident,
    /** Replaces what the next actions fetch returns. */
    setActions: (next: ActionItemView[]) => {
      actions = next;
    },
  };
}
