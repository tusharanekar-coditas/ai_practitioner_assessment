import type { IncidentRole, IncidentStatus, Severity } from '@im/shared';
import { formatIncidentNumber } from '@im/shared';
import type { TestAgent } from './auth';
import { API } from './auth';
import { testPrisma } from './db';
import { createUser } from './users';

export interface InsertIncidentOptions {
  title?: string;
  summary?: string;
  severity?: Severity;
  status?: IncidentStatus;
  /** Becomes the `COMMANDER` participant (and `declaredBy` unless `declaredById` is given). */
  commanderId?: string;
  declaredById?: string;
  serviceIds?: string[];
  createdAt?: Date;
  resolvedAt?: Date | null;
  closedAt?: Date | null;
}

export interface InsertedIncident {
  id: string;
  seq: number;
  number: string;
  title: string;
  severity: Severity;
  status: IncidentStatus;
  createdAt: Date;
  declaredById: string;
}

/**
 * Writes an incident straight into the test database (no service code, no timeline entry, no events), for tests of
 * everything that is not "declare". With `commanderId` it also inserts the `COMMANDER` participant row.
 * Without any user it creates one so the `declared_by_id` foreign key holds.
 */
export async function insertIncident(options: InsertIncidentOptions = {}): Promise<InsertedIncident> {
  const prisma = testPrisma();
  const declaredById = options.declaredById ?? options.commanderId ?? (await createUser()).id;
  const row = await prisma.incident.create({
    data: {
      title: options.title ?? 'Checkout is failing',
      summary: options.summary ?? 'Customers see errors when paying',
      severity: options.severity ?? 'SEV3',
      status: options.status ?? 'INVESTIGATING',
      declaredById,
      createdAt: options.createdAt,
      resolvedAt: options.resolvedAt ?? null,
      closedAt: options.closedAt ?? null,
    },
  });
  if (options.commanderId) {
    await prisma.participant.create({
      data: {
        incidentId: row.id,
        userId: options.commanderId,
        role: 'COMMANDER',
        addedById: options.commanderId,
      },
    });
  }
  if (options.serviceIds?.length) {
    await prisma.incidentService.createMany({
      data: options.serviceIds.map((serviceId) => ({ incidentId: row.id, serviceId })),
    });
  }
  return {
    id: row.id,
    seq: row.seq,
    number: formatIncidentNumber(row.seq),
    title: row.title,
    severity: row.severity,
    status: row.status,
    createdAt: row.createdAt,
    declaredById,
  };
}

/**
 * Inserts a participant row directly (setup, no timeline entry, no event). `addedById` defaults to the user
 * themself, like a self-join. `roleSince` can be set to control the order inside a role group.
 */
export async function addParticipant(
  incidentId: string,
  userId: string,
  role: IncidentRole,
  options: { addedById?: string; roleSince?: Date } = {},
): Promise<void> {
  await testPrisma().participant.create({
    data: { incidentId, userId, role, addedById: options.addedById ?? userId, roleSince: options.roleSince },
  });
}

export interface DeclareBody {
  title?: string;
  severity?: Severity;
  summary?: string;
  serviceIds: string[];
}

/**
 * Declares an incident through the real endpoint as the logged-in `agent` (see `loginAs`). Returns the Supertest
 * response, so tests can check both success and failure. `serviceIds` is required: pick catalog fixtures.
 */
export function declareAs(agent: TestAgent, overrides: DeclareBody) {
  return agent.post(`${API}/incidents`).send({
    title: 'Checkout is failing',
    severity: 'SEV3',
    summary: 'Customers see errors when paying',
    ...overrides,
  });
}
