import type { ActionStatus, ActionType } from '@im/shared';
import { toDbDate } from '@im/shared';
import { testPrisma } from './db';
import { addParticipant } from './incidents';
import type { PeopleWorld } from './people';
import { createPeopleWorld } from './people';

export interface CreateActionOptions {
  incident: { id: string };
  owner: { id: string };
  /** Default: the owner. */
  createdBy?: { id: string };
  type?: ActionType;
  status?: ActionStatus;
  title?: string;
  description?: string | null;
  /** `YYYY-MM-DD` */
  dueDate?: string | null;
  postmortemId?: string | null;
  createdAt?: Date;
  /** Default for DONE and CANCELLED: now. Always null for the other statuses. */
  endedAt?: Date | null;
}

/** Inserts an action straight into the test database (no service code, no timeline entry, no event). Returns its id. */
export async function createAction(options: CreateActionOptions): Promise<{ id: string }> {
  const status = options.status ?? 'OPEN';
  const ended = status === 'DONE' || status === 'CANCELLED';
  const type = options.type ?? (options.postmortemId ? 'FOLLOW_UP' : 'MITIGATION');
  const row = await testPrisma().actionItem.create({
    data: {
      incidentId: options.incident.id,
      ownerId: options.owner.id,
      createdById: (options.createdBy ?? options.owner).id,
      type,
      status,
      title: options.title ?? 'Roll back the deploy',
      description: options.description ?? null,
      dueDate: options.dueDate ? toDbDate(options.dueDate) : null,
      postmortemId: options.postmortemId ?? null,
      createdAt: options.createdAt,
      endedAt: ended ? (options.endedAt ?? new Date()) : null,
    },
    select: { id: true },
  });
  return row;
}

/** The fixtures of modules/actions/testcases.md (a fresh set per test file), built on the people world. */
export interface ActionsWorld extends PeopleWorld {
  /** `MITIGATION` on `inc`, owner `resp`, created by `ic`, `OPEN`, no due date. */
  mit: { id: string };
  /** `FOLLOW_UP` on `closedInc`, owner `resp`, `OPEN`, due `2026-12-10`. */
  fu: { id: string };
  /** `MITIGATION` on `closedInc`, owner `resp`, `IN_PROGRESS`. */
  closedMit: { id: string };
}

/**
 * Creates the people world (`ic`, `cl`, `resp`, `resp2`, `obs`, `outsider`, `inactive`, `admin`, `inc`, `resolvedInc`,
 * `closedInc`) with `cl` as `COMMS_LEAD` of `inc` (as in the testcases fixture list), plus `mit`, `fu` and `closedMit`.
 */
export async function createActionsWorld(): Promise<ActionsWorld> {
  const world = await createPeopleWorld();
  await addParticipant(world.inc.id, world.cl.id, 'COMMS_LEAD');
  const mit = await createAction({
    incident: world.inc,
    owner: world.resp,
    createdBy: world.ic,
    type: 'MITIGATION',
  });
  const fu = await createAction({
    incident: world.closedInc,
    owner: world.resp,
    createdBy: world.ic,
    type: 'FOLLOW_UP',
    dueDate: '2026-12-10',
  });
  const closedMit = await createAction({
    incident: world.closedInc,
    owner: world.resp,
    createdBy: world.ic,
    type: 'MITIGATION',
    status: 'IN_PROGRESS',
  });
  return { ...world, mit, fu, closedMit };
}
