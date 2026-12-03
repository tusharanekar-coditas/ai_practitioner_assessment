import type { ActionField, IncidentRole } from '@im/shared';
import type { PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import type { Clock } from '../../common/clock';
import type { Tx, TransactionRunner } from '../../common/db';
import { notFound } from '../../common/errors';
import type { PendingEvents } from '../../common/event-bus';
import type { UserService } from '../auth/users.service';
import type { IncidentCore, IncidentService } from '../incidents';
import type { ParticipantService } from '../people';
import type { TimelineService } from '../timeline-postmortem';
import type { ActionRecord } from './actions.repository';
import { actionsRepository as repo } from './actions.repository';

/** The logged-in user performing a write (`req.user`). */
export type Actor = Express.AuthUser;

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
}

export function createActionService(deps: ActionServiceDeps): ActionService {
  const write = createActionWriteRunner(deps);
  return { write };
}
