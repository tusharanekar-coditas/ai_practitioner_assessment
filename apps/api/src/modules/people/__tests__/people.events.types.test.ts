import { describe, expect, it } from 'vitest';
import type { DomainEventMap } from '../../../common/event-bus';
import { EventBus, PendingEvents } from '../../../common/event-bus';
import { queueParticipantEvent } from '../people.events';

describe('typed bus map for people events', () => {
  it('TC-1.4-06 a payload without its fields does not compile (checked by tsc, not at run time)', () => {
    const bus = new EventBus();
    // @ts-expect-error `role` is missing from participant.joined
    const missingRole: DomainEventMap['participant.joined'] = {
      incidentId: 'i',
      actorId: 'a',
      occurredAt: '2026-12-03T10:00:00.000Z',
      userId: 'u',
    };
    expect(missingRole).toBeDefined();
    // @ts-expect-error an unknown event name is refused
    bus.on('participant.unknown', () => undefined);
  });

  it('queueParticipantEvent adds the common fields and queues exactly one event', () => {
    const events = new PendingEvents();
    const bus = new EventBus();
    const seen: unknown[] = [];
    bus.on('participant.left', (p) => {
      seen.push(p);
    });
    queueParticipantEvent(
      { events, incidentId: 'i', actorId: 'a', occurredAt: new Date('2026-12-03T10:00:00.000Z') },
      'participant.left',
      { userId: 'u', role: 'RESPONDER' },
    );
    expect(events.size).toBe(1);
    expect(seen).toEqual([]); // nothing reaches the bus before flush (after commit)
    events.flush(bus);
    expect(seen).toEqual([
      {
        incidentId: 'i',
        actorId: 'a',
        occurredAt: '2026-12-03T10:00:00.000Z',
        userId: 'u',
        role: 'RESPONDER',
      },
    ]);
  });
});
