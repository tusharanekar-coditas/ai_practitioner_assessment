import type { ParticipantEventName, ParticipantEvents } from '@im/shared';
import type { DomainEventMap, PendingEvents } from '../../common/event-bus';

/** Who did what and when, for the common fields of every people event (contract C5). */
export interface EventContext {
  events: PendingEvents;
  incidentId: string;
  actorId: string;
  /** The same instant as the timeline entry of the change. */
  occurredAt: Date;
}

/**
 * Queues one people event on the transaction's after-commit queue (PE-R13): it reaches the bus only if the
 * transaction commits, so a rollback drops it together with the timeline entry. No free text in payloads.
 */
export function queueParticipantEvent<K extends ParticipantEventName>(
  ctx: EventContext,
  name: K,
  payload: ParticipantEvents[K],
): void {
  const event = {
    incidentId: ctx.incidentId,
    actorId: ctx.actorId,
    occurredAt: ctx.occurredAt.toISOString(),
    ...payload,
  };
  ctx.events.queue(name, event as unknown as DomainEventMap[K]);
}
