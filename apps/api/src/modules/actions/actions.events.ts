import type { ActionEventName, ActionEvents } from '@im/shared';
import type { DomainEventMap, PendingEvents } from '../../common/event-bus';

/** Who did what and when, for the common fields of every action event (contract C5). */
export interface ActionEventContext {
  events: PendingEvents;
  incidentId: string;
  actorId: string;
  /** The same instant as the timeline entry of the change. */
  occurredAt: Date;
}

/**
 * Queues one action event on the transaction's after-commit queue (AC-R12): it reaches the bus only if the
 * transaction commits, so a rollback drops it together with the timeline entry. No free text in payloads.
 */
export function queueActionEvent<K extends ActionEventName>(
  ctx: ActionEventContext,
  name: K,
  payload: ActionEvents[K],
): void {
  const event = {
    incidentId: ctx.incidentId,
    actorId: ctx.actorId,
    occurredAt: ctx.occurredAt.toISOString(),
    ...payload,
  };
  ctx.events.queue(name, event as unknown as DomainEventMap[K]);
}
