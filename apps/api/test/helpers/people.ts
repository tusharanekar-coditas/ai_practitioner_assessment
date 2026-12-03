import type { IncidentRole } from '@im/shared';
import type { DomainEventName, EventBus } from '../../src/common/event-bus';
import { testPrisma } from './db';
import type { InsertedIncident } from './incidents';
import { addParticipant, insertIncident } from './incidents';
import type { TestUser } from './users';
import { createUser } from './users';

export { addParticipant } from './incidents';

/** The fixtures of modules/people/testcases.md (a fresh set per test file). `cl` is not a participant until a test adds them. */
export interface PeopleWorld {
  ic: TestUser;
  cl: TestUser;
  resp: TestUser;
  resp2: TestUser;
  obs: TestUser;
  /** Deactivated, `RESPONDER` of every incident below. */
  gone: TestUser;
  outsider: TestUser;
  inactive: TestUser;
  admin: TestUser;
  inc: InsertedIncident;
  resolvedInc: InsertedIncident;
  closedInc: InsertedIncident;
}

/** Creates the users and the three incidents (`INVESTIGATING`, `RESOLVED`, `CLOSED`) with the same people each. */
export async function createPeopleWorld(): Promise<PeopleWorld> {
  const name = (n: string) => ({ name: n, email: `${n.toLowerCase().replace(/\s+/g, '.')}@x.test` });
  const ic = await createUser(name('Ida IC'));
  const cl = await createUser(name('Carl CommsLead'));
  const resp = await createUser(name('Rita Responder'));
  const resp2 = await createUser(name('Rob Responder'));
  const obs = await createUser(name('Olga Observer'));
  const gone = await createUser({ ...name('Gus Gone'), isActive: false });
  const outsider = await createUser(name('Otto Outsider'));
  const inactive = await createUser({ ...name('Ina Inactive'), isActive: false });
  const admin = await createUser({ ...name('Adam Admin'), role: 'ADMIN' });

  const mk = async (opts: Parameters<typeof insertIncident>[0]) => {
    const incident = await insertIncident({ commanderId: ic.id, ...opts });
    await addParticipant(incident.id, resp.id, 'RESPONDER');
    await addParticipant(incident.id, resp2.id, 'RESPONDER');
    await addParticipant(incident.id, obs.id, 'OBSERVER');
    await addParticipant(incident.id, gone.id, 'RESPONDER');
    return incident;
  };
  const inc = await mk({ status: 'INVESTIGATING' });
  const resolvedInc = await mk({ status: 'RESOLVED', resolvedAt: new Date() });
  const closedInc = await mk({ status: 'CLOSED', resolvedAt: new Date(), closedAt: new Date() });
  return { ic, cl, resp, resp2, obs, gone, outsider, inactive, admin, inc, resolvedInc, closedInc };
}

/** Every domain event name the helper listens to. Extend when a module adds events. */
const EVENT_NAMES: DomainEventName[] = [
  'user.deactivated',
  'incident.declared',
  'incident.severity-changed',
  'incident.status-changed',
  'incident.details-updated',
  'timeline.entry-created',
  'participant.joined',
  'participant.added',
  'participant.role-changed',
  'participant.left',
  'participant.removed',
  'participant.commander-changed',
  'action.created',
  'action.updated',
];

export interface CapturedEvent {
  event: DomainEventName;
  payload: Record<string, unknown>;
}

/** Records every event emitted on the bus (the `captureEvents()` helper of the people plan, section 6). */
export function captureEvents(bus: EventBus) {
  const events: CapturedEvent[] = [];
  for (const event of EVENT_NAMES) {
    bus.on(event, (payload) => {
      events.push({ event, payload: payload as unknown as Record<string, unknown> });
    });
  }
  return {
    events,
    /** Events whose name starts with the prefix, e.g. `participant.`. */
    withPrefix: (prefix: string) => events.filter((e) => e.event.startsWith(prefix)),
    clear: () => {
      events.length = 0;
    },
  };
}

/** Timeline entries of an incident, oldest first (`timelineOf` of the people plan, section 6). */
export async function timelineOf(incidentId: string, types?: string[]) {
  const rows = await testPrisma().timelineEntry.findMany({
    where: { incidentId, ...(types ? { type: { in: types as never[] } } : {}) },
    orderBy: { seq: 'asc' },
  });
  return rows.map((r) => ({
    type: r.type as string,
    actorId: r.actorId,
    details: r.details as Record<string, unknown>,
  }));
}

/** Current roles on an incident, by user id. */
export async function rolesOf(incidentId: string): Promise<Map<string, IncidentRole>> {
  const rows = await testPrisma().participant.findMany({ where: { incidentId } });
  return new Map(rows.map((r) => [r.userId, r.role]));
}
