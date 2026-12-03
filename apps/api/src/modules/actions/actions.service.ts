import type {
  ActionField,
  ActionItemQuery,
  MyActionItemQuery,
  Paginated,
  ActionItemView,
  ActionStatus,
  ActionType,
  ChangeActionStatusInput,
  CreateActionItemInput,
  IncidentRole,
  UpdateActionItemInput,
} from '@im/shared';
import {
  ActionErrorCode,
  createFollowUpInputSchema,
  DEFAULT_PAGE_SIZE,
  ErrorCode,
  IncidentErrorCode,
} from '@im/shared';
import type { PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import type { Clock } from '../../common/clock';
import type { Tx, TransactionRunner } from '../../common/db';
import { pendingEventsFor } from '../../common/db';
import { AppError, badRequest, conflict, forbidden, notFound } from '../../common/errors';
import type { PendingEvents } from '../../common/event-bus';
import type { UserService } from '../auth/users.service';
import type { IncidentCore, IncidentService } from '../incidents';
import { incidentClosed } from '../incidents';
import type { ParticipantService } from '../people';
import type { TimelineService } from '../timeline-postmortem';
import {
  actionPermissions,
  authorizeActionWrite,
  checkClosedForEdit,
  checkClosedForStatus,
  diffActionDetails,
  normalizeDescription,
  planStatusChange,
} from './actions.domain';
import { queueActionEvent } from './actions.events';
import { toActionItemView } from './actions.mapper';
import type { ActionRecord, ActionViewRow } from './actions.repository';
import { actionsRepository as repo } from './actions.repository';

/** The logged-in user performing a write (`req.user`). */
export type Actor = Pick<Express.AuthUser, 'id'>;

// ---- Write skeleton (plan section 4.3) ----

/** What a write flow body gets: everything is read under the incident row lock, in the same transaction. */
export interface ActionWriteContext {
  tx: Tx;
  /** The after-commit queue of this transaction: queue action events here. */
  events: PendingEvents;
  actor: Actor;
  /** The incident, read after taking its lock. No status check: the body applies the Closed rule at the right step (C1). */
  incident: IncidentCore;
  /** The action, fresh under the lock. `null` when the target is an incident (create). */
  action: ActionRecord | null;
  /** The actor's role on the incident. `null` when they have none, or when the target is an incident (create). */
  role: IncidentRole | null;
  /** One instant for the whole change: row timestamps, the timeline entry and the event. */
  now: Date;
}

/** A write targets an incident (create) or an existing action (status change, edit). */
export type WriteTarget = { incidentId: string } | { actionId: string };

/**
 * What a flow body reports. `event` is absent for a no-op (AC-R11). Otherwise it names the event the body queued;
 * the runner logs it after commit.
 */
export interface WriteOutcome {
  actionId: string;
  event?: { name: 'action.created' } | { name: 'action.updated'; fields: ActionField[] };
}

/** The outcome plus the incident it happened on (read under the lock). */
export type WriteResult = WriteOutcome & { incidentId: string };

export type ActionWriteBody = (ctx: ActionWriteContext) => Promise<WriteOutcome>;

export interface ActionWriteRunnerDeps {
  transactions: TransactionRunner;
  incidentService: Pick<IncidentService, 'lockForUpdate'>;
  participantService: Pick<ParticipantService, 'getRole'>;
  clock: Clock;
  logger: Logger;
}

/** The skeleton as two pieces: inside a transaction someone else owns (`createFollowUp`), and as a whole transaction. */
export interface ActionWriteRunner {
  /** Steps 1-4 of plan section 4.3 and the body, inside `tx`. Queues events on `events`; logs nothing (not committed yet). */
  inTransaction(
    tx: Tx,
    events: PendingEvents,
    actor: Actor,
    target: WriteTarget,
    body: ActionWriteBody,
  ): Promise<WriteResult>;
  /** One transaction around `inTransaction`; after commit, one `info` log of the change. */
  run(actor: Actor, target: WriteTarget, body: ActionWriteBody): Promise<WriteResult>;
}

/**
 * The one way every action write starts and ends, so the check order (C1, AC-R20) and AC-R10 / AC-R12 / AC-R19
 * cannot drift: find the action's incident (`404`), lock the incident row (`404`), re-read the action under the lock,
 * load the actor's role, run the flow body (`403`, `400`, `409`, write, timeline entry, event), commit, then the
 * after-commit queue emits the events and one `info` line is logged. Titles and descriptions are never logged.
 */
export function createActionWriteRunner(deps: ActionWriteRunnerDeps): ActionWriteRunner {
  const { transactions, incidentService, participantService, clock, logger } = deps;

  async function inTransaction(
    tx: Tx,
    events: PendingEvents,
    actor: Actor,
    target: WriteTarget,
    body: ActionWriteBody,
  ): Promise<WriteResult> {
    let incidentId: string;
    if ('incidentId' in target) {
      incidentId = target.incidentId;
    } else {
      const found = await repo.findIncidentId(tx, target.actionId);
      if (!found) throw notFound('Action item not found');
      incidentId = found;
    }
    const incident = await incidentService.lockForUpdate(tx, incidentId);
    let action: ActionRecord | null = null;
    let role: IncidentRole | null = null;
    if ('actionId' in target) {
      action = await repo.getForWrite(tx, target.actionId);
      if (!action) throw notFound('Action item not found');
      role = await participantService.getRole(incidentId, actor.id, { tx });
    }
    const outcome = await body({ tx, events, actor, incident, action, role, now: clock() });
    return { ...outcome, incidentId: incident.id };
  }

  return {
    inTransaction,
    async run(actor, target, body) {
      const outcome = await transactions.run((tx, events) => inTransaction(tx, events, actor, target, body));
      if (outcome.event) {
        logger.info(
          {
            event: outcome.event.name,
            actorId: actor.id,
            incidentId: outcome.incidentId,
            actionId: outcome.actionId,
            fields: 'fields' in outcome.event ? outcome.event.fields : undefined,
          },
          'Action change',
        );
      }
      return outcome;
    },
  };
}

// ---- actionService ----

export interface ActionServiceDeps {
  prisma: PrismaClient;
  clock: Clock;
  logger: Logger;
  transactions: TransactionRunner;
  incidentService: IncidentService;
  userService: UserService;
  timelineService: TimelineService;
  participantService: ParticipantService;
}

/**
 * `actionService` (CONTEXT.md section 10 C3): the endpoint flows (UC-1 to UC-6) and the ports other modules use
 * (UC-8). Flows are added task by task.
 */
export interface ActionService {
  /** The write skeleton, for flows and tests. */
  readonly write: ActionWriteRunner;
  /** UC-1. Participants with role COMMANDER, COMMS_LEAD or RESPONDER, incident not CLOSED. */
  create(actor: Actor, incidentId: string, input: CreateActionItemInput): Promise<ActionItemView>;
  /** UC-4. Any logged-in user. `404` for an unknown incident. */
  listForIncident(
    viewer: Actor,
    incidentId: string,
    query: ActionItemQuery,
  ): Promise<Paginated<ActionItemView>>;
  /** UC-5. Any logged-in user. */
  get(viewer: Actor, actionId: string): Promise<ActionItemView>;
  /** UC-6. The actions the viewer owns, across all incidents. */
  listMine(viewer: Actor, query: MyActionItemQuery): Promise<Paginated<ActionItemView>>;
  // ---- Ports for other modules (spec section 9.1, contract C3) ----

  /**
   * UC-8 (PM-3). Creates a `FOLLOW_UP` linked to a postmortem inside the caller's transaction (`tx` first, it must come
   * from `TransactionRunner.run`). Same checks as `create`; the timeline entry and `action.created` ride on the caller's
   * commit. The caller guarantees the postmortem belongs to the incident and may be edited.
   */
  createFollowUp(tx: Tx, input: FollowUpInput): Promise<ActionItemView>;
  /** The follow-ups of a postmortem in display order. Permissions are for `viewerId`, all `false` without one. */
  listByPostmortem(postmortemId: string, opts?: { viewerId?: string }): Promise<ActionItemView[]>;
  /** UC-4 for server-side callers. `404` for an unknown incident. */
  listByIncident(
    incidentId: string,
    filters?: Partial<ActionItemQuery>,
    opts?: { viewerId?: string },
  ): Promise<Paginated<ActionItemView>>;

  /** UC-3. The owner or the IC edits title, description, due date and owner. No real change is a no-op `200`. */
  update(actor: Actor, actionId: string, input: UpdateActionItemInput): Promise<ActionItemView>;
  /** UC-2. The owner or the IC. Same status is a no-op `200`. */
  changeStatus(actor: Actor, actionId: string, input: ChangeActionStatusInput): Promise<ActionItemView>;
}

/** Input of `createFollowUp`: the create shape without `type`, plus where it belongs and who asks. */
export interface FollowUpInput {
  incidentId: string;
  postmortemId: string;
  title: string;
  description?: string | null;
  ownerId: string;
  dueDate?: string | null;
  actorId: string;
}

/** Roles that may create actions (AC-R2). Observers are read-only. */
const CREATOR_ROLES: readonly IncidentRole[] = ['COMMANDER', 'COMMS_LEAD', 'RESPONDER'];

export function createActionService(deps: ActionServiceDeps): ActionService {
  const { prisma, incidentService, userService, timelineService, participantService } = deps;
  const write = createActionWriteRunner(deps);

  /** AC-R3, A10: an unknown or deactivated owner is `400 INVALID_OWNER`. Returns the owner's name for the timeline. */
  async function requireActiveOwner(tx: Tx, ownerId: string): Promise<{ id: string; name: string }> {
    try {
      const owner = await userService.getActiveUserOrThrow(ownerId, { tx });
      return { id: owner.id, name: owner.name };
    } catch (err) {
      if (err instanceof AppError && (err.code === ErrorCode.NOT_FOUND || err.code === 'USER_INACTIVE')) {
        throw badRequest('The owner must be an active user', { ownerId }, ActionErrorCode.INVALID_OWNER);
      }
      throw err;
    }
  }

  const toView = (
    row: ActionViewRow,
    viewerId: string | null,
    viewerRole: IncidentRole | null,
  ): ActionItemView =>
    toActionItemView(
      row,
      actionPermissions({
        viewerId,
        viewerRole,
        ownerId: row.owner.id,
        type: row.type,
        incidentStatus: row.incident.status,
      }),
    );

  /**
   * The view of an action for one viewer: refs from the repository, permissions from the viewer's incident role
   * (A11). Pass `tx` to read inside a transaction that has not committed yet.
   */
  async function viewOf(actionId: string, viewerId: string | null, tx?: Tx): Promise<ActionItemView> {
    const row = await repo.getView(tx ?? prisma, actionId);
    if (!row) throw notFound('Action item not found');
    const role = viewerId
      ? await participantService.getRole(row.incident.id, viewerId, tx ? { tx } : {})
      : null;
    return toView(row, viewerId, role);
  }

  /**
   * UC-1 and UC-8 steps after the lock (plan A9): role (`403`), owner (`400`), Closed rule (`409`), insert,
   * `ACTION_CREATED`, `action.created`. `postmortemId` is set only by `createFollowUp`.
   */
  async function createBody(
    ctx: ActionWriteContext,
    input: { title: string; description?: string | null; ownerId: string; dueDate?: string | null },
    kind: { type: ActionType; postmortemId: string | null },
  ): Promise<WriteOutcome> {
    const { tx, actor, incident, now } = ctx;
    await participantService.requireIncidentRole(incident.id, actor.id, CREATOR_ROLES, { tx });
    const owner = await requireActiveOwner(tx, input.ownerId);
    // The row is already locked by this transaction, so this does not wait; it only applies the 409 (A9).
    await incidentService.assertWritable(tx, incident.id);

    const title = input.title.trim();
    const dueDate = input.dueDate ?? null;
    const actionId = await repo.insert(tx, {
      incidentId: incident.id,
      postmortemId: kind.postmortemId,
      type: kind.type,
      title,
      description: normalizeDescription(input.description),
      ownerId: owner.id,
      createdById: actor.id,
      dueDate,
    });
    await timelineService.record(tx, {
      incidentId: incident.id,
      type: 'ACTION_CREATED',
      actorId: actor.id,
      occurredAt: now,
      details: {
        actionItemId: actionId,
        title,
        type: kind.type,
        owner: { id: owner.id, name: owner.name },
        dueDate,
        postmortemId: kind.postmortemId,
      },
    });
    queueActionEvent(
      { events: ctx.events, incidentId: incident.id, actorId: actor.id, occurredAt: now },
      'action.created',
      { actionId, ownerId: owner.id, type: kind.type, status: 'OPEN' },
    );
    return { actionId, event: { name: 'action.created' } };
  }

  /**
   * UC-2 steps after the lock (plan A7, A8): owner or IC (`403`), Closed rule by type (`409`), transition (`409`) or
   * no-op, update, `ACTION_UPDATED`, `action.updated`. The Closed rule runs before the no-op check.
   */
  async function statusBody(ctx: ActionWriteContext, to: ActionStatus): Promise<WriteOutcome> {
    const { tx, actor, incident, now } = ctx;
    const action = ctx.action!;
    if (!authorizeActionWrite({ viewerId: actor.id, viewerRole: ctx.role, ownerId: action.ownerId }).ok) {
      throw forbidden('Only the owner or the Incident Commander can change this action');
    }
    if (!checkClosedForStatus({ incidentStatus: incident.status, type: action.type }).ok)
      throw incidentClosed();
    const plan = planStatusChange({ from: action.status, to, now });
    if (!plan.ok) {
      if (plan.code === 'NO_CHANGE') return { actionId: action.id };
      throw conflict(
        IncidentErrorCode.INVALID_TRANSITION,
        `An action cannot go from ${plan.details.from} to ${plan.details.to}`,
        plan.details,
      );
    }
    await repo.update(tx, action.id, { status: plan.status, endedAt: plan.endedAt });
    await timelineService.record(tx, {
      incidentId: incident.id,
      type: 'ACTION_UPDATED',
      actorId: actor.id,
      occurredAt: now,
      details: {
        actionItemId: action.id,
        title: action.title,
        changes: { status: { from: action.status, to: plan.status } },
      },
    });
    queueActionEvent(
      { events: ctx.events, incidentId: incident.id, actorId: actor.id, occurredAt: now },
      'action.updated',
      {
        actionId: action.id,
        ownerId: action.ownerId,
        type: action.type,
        status: plan.status,
        fields: ['status'],
      },
    );
    return { actionId: action.id, event: { name: 'action.updated', fields: ['status'] } };
  }

  /**
   * UC-3 steps after the lock (plan A7, A8, A10): owner or IC (`403`), owner check only on a real owner change
   * (`400`), Closed rule for both types (`409`), diff or no-op, update, one `ACTION_UPDATED` listing every changed
   * field, `action.updated`. A description change is `{ changed: true }`: the text is never copied.
   */
  async function editBody(ctx: ActionWriteContext, input: UpdateActionItemInput): Promise<WriteOutcome> {
    const { tx, actor, incident, now } = ctx;
    const action = ctx.action!;
    if (!authorizeActionWrite({ viewerId: actor.id, viewerRole: ctx.role, ownerId: action.ownerId }).ok) {
      throw forbidden('Only the owner or the Incident Commander can change this action');
    }
    const newOwner =
      input.ownerId !== undefined && input.ownerId !== action.ownerId
        ? await requireActiveOwner(tx, input.ownerId)
        : null;
    if (!checkClosedForEdit({ incidentStatus: incident.status }).ok) throw incidentClosed();

    const diff = diffActionDetails(action, input);
    if (diff.fields.length === 0) return { actionId: action.id };

    let owner: { from: { id: string; name: string }; to: { id: string; name: string } } | undefined;
    if (diff.ownerChange && newOwner) {
      const names = await userService.getSummariesByIds([diff.ownerChange.fromId], { tx });
      const from = names.get(diff.ownerChange.fromId);
      owner = { from: { id: diff.ownerChange.fromId, name: from?.name ?? '' }, to: newOwner };
    }
    await repo.update(tx, action.id, diff.data);
    const title = diff.data.title ?? action.title;
    await timelineService.record(tx, {
      incidentId: incident.id,
      type: 'ACTION_UPDATED',
      actorId: actor.id,
      occurredAt: now,
      details: { actionItemId: action.id, title, changes: { ...diff.changes, ...(owner ? { owner } : {}) } },
    });
    queueActionEvent(
      { events: ctx.events, incidentId: incident.id, actorId: actor.id, occurredAt: now },
      'action.updated',
      {
        actionId: action.id,
        ownerId: diff.data.ownerId ?? action.ownerId,
        type: action.type,
        status: action.status,
        fields: diff.fields,
      },
    );
    return { actionId: action.id, event: { name: 'action.updated', fields: diff.fields } };
  }

  async function listByIncident(
    incidentId: string,
    filters: Partial<ActionItemQuery> = {},
    opts: { viewerId?: string } = {},
  ): Promise<Paginated<ActionItemView>> {
    await incidentService.getIncidentOrThrow(incidentId);
    const viewerId = opts.viewerId ?? null;
    const role = viewerId ? await participantService.getRole(incidentId, viewerId) : null;
    const page = filters.page ?? 1;
    const pageSize = filters.pageSize ?? DEFAULT_PAGE_SIZE;
    const { rows, total } = await repo.listByIncident(
      prisma,
      incidentId,
      { status: filters.status, type: filters.type },
      { page, pageSize },
    );
    return { items: rows.map((row) => toView(row, viewerId, role)), total, page, pageSize };
  }

  return {
    write,

    listForIncident(viewer, incidentId, query) {
      return listByIncident(incidentId, query, { viewerId: viewer.id });
    },

    listByIncident,

    async listByPostmortem(postmortemId, opts = {}) {
      const rows = await repo.listByPostmortem(prisma, postmortemId);
      // A postmortem belongs to one incident, so one role lookup serves every row (A11).
      const first = rows[0];
      const viewerId = opts.viewerId ?? null;
      const role = first && viewerId ? await participantService.getRole(first.incident.id, viewerId) : null;
      return rows.map((row) => toView(row, viewerId, role));
    },

    async createFollowUp(tx, input) {
      const events = pendingEventsFor(tx);
      if (!events) {
        throw new Error('createFollowUp must run inside TransactionRunner.run (no after-commit queue found)');
      }
      const { incidentId, postmortemId, actorId, ...fields } = input;
      // `.strict()`: a `type` (or any other stray key) is a 400, not silently ignored (AC-R4).
      const body = createFollowUpInputSchema.parse(fields);
      const { actionId } = await write.inTransaction(tx, events, { id: actorId }, { incidentId }, (ctx) =>
        createBody(ctx, body, { type: 'FOLLOW_UP', postmortemId }),
      );
      return viewOf(actionId, actorId, tx);
    },

    get(viewer, actionId) {
      return viewOf(actionId, viewer.id);
    },

    async listMine(viewer, query) {
      const { rows, total } = await repo.listByOwner(
        prisma,
        viewer.id,
        {
          status: query.status,
          type: query.type,
          dueBefore: query.dueBefore,
          sort: query.sort,
          order: query.order,
        },
        query,
      );
      // The viewer owns every row, so no role lookup: only the owner rule and the Closed rules apply (A11).
      return {
        items: rows.map((row) => toView(row, viewer.id, null)),
        total,
        page: query.page,
        pageSize: query.pageSize,
      };
    },

    async update(actor, actionId, input) {
      await write.run(actor, { actionId }, (ctx) => editBody(ctx, input));
      return viewOf(actionId, actor.id);
    },

    async changeStatus(actor, actionId, input) {
      await write.run(actor, { actionId }, (ctx) => statusBody(ctx, input.status));
      return viewOf(actionId, actor.id);
    },

    async create(actor, incidentId, input) {
      const { actionId } = await write.run(actor, { incidentId }, (ctx) =>
        createBody(ctx, input, { type: input.type, postmortemId: null }),
      );
      return viewOf(actionId, actor.id);
    },
  };
}
