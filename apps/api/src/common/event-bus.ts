import type {
  ActionEvents,
  IncidentStatus,
  ParticipantEvents,
  Severity,
  TimelineEntryType,
} from '@im/shared';
import { EventEmitter } from 'node:events';

/** Fields every incident-scoped event carries (contract C5). No free text. `occurredAt` is ISO 8601 UTC. */
export interface IncidentEventBase {
  incidentId: string;
  actorId: string | null;
  occurredAt: string;
}

/**
 * Domain events on the in-process bus (CONTEXT.md section 10 C5): names are `<entity>.<kebab-past-tense-verb>`.
 * Each module adds its own events here. Events are emitted only after the transaction that caused them commits.
 */
export interface DomainEventMap {
  /** auth: a user was deactivated. `realtime` disconnects that user's sockets. */
  'user.deactivated': { userId: string };
  /** incidents: a new incident was declared (UC-1). */
  'incident.declared': IncidentEventBase & { number: string; severity: Severity; status: IncidentStatus };
  /** incidents: severity changed (UC-2). `status` is the status at that moment. */
  'incident.severity-changed': IncidentEventBase & {
    number: string;
    from: Severity;
    to: Severity;
    status: IncidentStatus;
  };
  /** incidents: status changed (UC-3). `severity` is the severity at that moment. */
  'incident.status-changed': IncidentEventBase & {
    number: string;
    from: IncidentStatus;
    to: IncidentStatus;
    severity: Severity;
  };
  /** incidents: title, summary or affected services changed (UC-4, UC-5). */
  'incident.details-updated': IncidentEventBase & {
    number: string;
    fields: ('title' | 'summary' | 'services')[];
    severity: Severity;
    status: IncidentStatus;
  };
  /** people: a user joined as Responder or Observer (UC-1). */
  'participant.joined': IncidentEventBase & ParticipantEvents['participant.joined'];
  /** people: the IC added a user (UC-2). */
  'participant.added': IncidentEventBase & ParticipantEvents['participant.added'];
  /** people: a role changed, by the IC or by the participant (UC-3, UC-4). */
  'participant.role-changed': IncidentEventBase & ParticipantEvents['participant.role-changed'];
  /** people: a participant left (UC-5). */
  'participant.left': IncidentEventBase & ParticipantEvents['participant.left'];
  /** people: the IC removed a participant (UC-6). */
  'participant.removed': IncidentEventBase & ParticipantEvents['participant.removed'];
  /** people: hand-off or Admin reassign (UC-7). The only event of that change. */
  'participant.commander-changed': IncidentEventBase & ParticipantEvents['participant.commander-changed'];
  /** actions: an action was created (UC-1, UC-8). */
  'action.created': IncidentEventBase & ActionEvents['action.created'];
  /** actions: status or details of an action changed (UC-2, UC-3). `fields` lists what changed. */
  'action.updated': IncidentEventBase & ActionEvents['action.updated'];
  /** timeline-postmortem: one entry was recorded (auto or note). Queued by `timelineService.record`. */
  'timeline.entry-created': IncidentEventBase & { entryId: string; type: TimelineEntryType };
}

export type DomainEventName = keyof DomainEventMap;
export type DomainEventListener<K extends DomainEventName> = (
  payload: DomainEventMap[K],
) => void | Promise<void>;

/** Typed in-process event bus. A throwing or rejecting listener never breaks the caller. */
export class EventBus {
  private readonly emitter = new EventEmitter();

  constructor(private readonly onListenerError: (err: unknown, event: string) => void = () => undefined) {
    // Several modules may listen to the same event.
    this.emitter.setMaxListeners(50);
  }

  /** Subscribes to an event. Returns an unsubscribe function. */
  on<K extends DomainEventName>(event: K, listener: DomainEventListener<K>): () => void {
    const wrapped = (payload: DomainEventMap[K]) => {
      try {
        const result = listener(payload);
        if (result instanceof Promise) result.catch((err: unknown) => this.onListenerError(err, event));
      } catch (err) {
        this.onListenerError(err, event);
      }
    };
    this.emitter.on(event, wrapped);
    return () => this.emitter.off(event, wrapped);
  }

  /** Delivers an event to listeners now. Services call this only via `PendingEvents.flush` after commit. */
  emit<K extends DomainEventName>(event: K, payload: DomainEventMap[K]): void {
    this.emitter.emit(event, payload);
  }
}

/** Events queued inside a transaction. `flush` delivers them once after commit; `discard` drops them on rollback. */
export class PendingEvents {
  private queued: { event: DomainEventName; payload: DomainEventMap[DomainEventName] }[] = [];

  queue<K extends DomainEventName>(event: K, payload: DomainEventMap[K]): void {
    this.queued.push({ event, payload });
  }

  get size(): number {
    return this.queued.length;
  }

  flush(bus: EventBus): void {
    const toSend = this.queued;
    this.queued = [];
    for (const { event, payload } of toSend) bus.emit(event, payload as never);
  }

  discard(): void {
    this.queued = [];
  }
}
