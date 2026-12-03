import type {
  ActionItemView,
  ParticipantView,
  IncidentDetail,
  IncidentSummary,
  IncidentViewer,
  ServiceDetail,
  TimelineEntryView,
  UserSummary,
} from '@im/shared';

export const IC_USER: UserSummary = {
  id: 'cccccccc-0000-4000-8000-000000000001',
  name: 'Ida IC',
  email: 'ida@example.test',
};

export const NO_RIGHTS: IncidentViewer = {
  role: null,
  canChangeSeverity: false,
  canChangeStatus: false,
  canEdit: false,
  allowedNextStatuses: [],
};

export const IC_VIEWER: IncidentViewer = {
  role: 'COMMANDER',
  canChangeSeverity: true,
  canChangeStatus: true,
  canEdit: true,
  allowedNextStatuses: ['RESOLVED', 'IDENTIFIED'],
};

export function makeService(overrides: Partial<ServiceDetail> = {}): ServiceDetail {
  return {
    id: '55555555-0000-4000-8000-000000000001',
    name: 'Checkout API',
    isActive: true,
    description: null,
    owningTeam: 'Payments',
    archivedAt: null,
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-01T10:00:00.000Z',
    ...overrides,
  };
}

export function makeIncidentSummary(overrides: Partial<IncidentSummary> = {}): IncidentSummary {
  return {
    id: 'aaaaaaaa-0000-4000-8000-000000000001',
    number: 'INC-0001',
    title: 'Checkout is failing',
    severity: 'SEV2',
    status: 'MONITORING',
    isActive: true,
    services: [{ id: '55555555-0000-4000-8000-000000000001', name: 'Checkout API', isActive: true }],
    commander: IC_USER,
    createdAt: '2026-12-03T10:00:00.000Z',
    resolvedAt: null,
    closedAt: null,
    ...overrides,
  };
}

export function makeIncidentDetail(overrides: Partial<IncidentDetail> = {}): IncidentDetail {
  return {
    ...makeIncidentSummary(),
    summary: 'Customers see errors when paying.',
    declaredBy: IC_USER,
    updatedAt: '2026-12-03T10:05:00.000Z',
    viewer: IC_VIEWER,
    ...overrides,
  };
}

export function makeTimelineEntry(overrides: Partial<TimelineEntryView> = {}): TimelineEntryView {
  return {
    id: 'eeeeeeee-0000-4000-8000-000000000001',
    incidentId: 'aaaaaaaa-0000-4000-8000-000000000001',
    type: 'SEVERITY_CHANGED',
    actor: { id: IC_USER.id, name: IC_USER.name },
    occurredAt: '2026-12-03T10:05:00.000Z',
    recordedAt: '2026-12-03T10:05:00.000Z',
    isBackfilled: false,
    body: null,
    details: { from: 'SEV3', to: 'SEV2' },
    editedAt: null,
    revisionCount: 0,
    ...overrides,
  };
}

/** `{ items, total, page, pageSize }` for a mocked list endpoint. */
export function page<T>(items: T[], overrides: { total?: number; page?: number; pageSize?: number } = {}) {
  return {
    items,
    total: overrides.total ?? items.length,
    page: overrides.page ?? 1,
    pageSize: overrides.pageSize ?? 20,
  };
}

let participantCounter = 0;

/** A `ParticipantView`. Each call without a `userId` makes a new person. */
export function makeParticipant(overrides: Partial<ParticipantView> = {}): ParticipantView {
  participantCounter += 1;
  const n = String(participantCounter).padStart(12, '0');
  return {
    userId: `dddddddd-0000-4000-8000-${n}`,
    name: `Person ${participantCounter}`,
    email: `person${participantCounter}@example.test`,
    isActive: true,
    role: 'RESPONDER',
    joinedAt: '2026-12-03T10:00:00.000Z',
    roleSince: '2026-12-03T10:00:00.000Z',
    addedBy: { id: IC_USER.id, name: IC_USER.name },
    ...overrides,
  };
}

/** An `ActionItemView`. Each call without an `id` makes a new action. */
let actionCounter = 0;
export function makeAction(overrides: Partial<ActionItemView> = {}): ActionItemView {
  actionCounter += 1;
  const n = String(actionCounter).padStart(12, '0');
  return {
    id: `ffffffff-0000-4000-8000-${n}`,
    postmortemId: null,
    type: 'MITIGATION',
    title: `Action ${actionCounter}`,
    description: null,
    status: 'OPEN',
    dueDate: null,
    endedAt: null,
    createdAt: '2026-12-03T10:00:00.000Z',
    updatedAt: '2026-12-03T10:00:00.000Z',
    owner: { id: 'bbbbbbbb-0000-4000-8000-0000000000aa', name: 'Olga Owner', isActive: true },
    createdBy: { id: IC_USER.id, name: IC_USER.name },
    incident: {
      id: 'aaaaaaaa-0000-4000-8000-000000000001',
      number: 'INC-0001',
      title: 'Checkout is failing',
      status: 'MONITORING',
    },
    permissions: { canChangeStatus: false, canEdit: false },
    ...overrides,
  };
}
