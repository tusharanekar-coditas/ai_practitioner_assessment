import { describe, expect, it } from 'vitest';
import type { DomainEventMap } from '../../../common/event-bus';
import { EventBus, PendingEvents } from '../../../common/event-bus';
import { queueActionEvent } from '../actions.events';

describe('typed bus map for action events', () => {
  it('TC-2.2-06 a payload with a wrong or unknown field does not compile (checked by tsc, not at run time)', () => {
    const bus = new EventBus();
    // @ts-expect-error `type` is missing from action.created
    const missingType: DomainEventMap['action.created'] = {
      incidentId: 'i',
      actorId: 'a',
      occurredAt: '2026-12-03T10:00:00.000Z',
      actionId: 'x',
      ownerId: 'o',
      status: 'OPEN',
    };
    expect(missingType).toBeDefined();
    const unknownKey: DomainEventMap['action.updated'] = {
      incidentId: 'i',
      actorId: 'a',
      occurredAt: '2026-12-03T10:00:00.000Z',
      actionId: 'x',
      ownerId: 'o',
      type: 'MITIGATION',
      status: 'DONE',
      fields: ['status'],
      // @ts-expect-error a free-text field is not part of the payload
      title: 'not allowed',
    };
    expect(unknownKey).toBeDefined();
    // @ts-expect-error `foo` is not a field name
    const badField: DomainEventMap['action.updated']['fields'] = ['foo'];
    expect(badField).toBeDefined();
    // @ts-expect-error an unknown event name is refused
    bus.on('action.deleted', () => undefined);
  });

  it('queueActionEvent adds the common fields and queues exactly one event, delivered on flush', () => {
    const events = new PendingEvents();
    const bus = new EventBus();
    const seen: unknown[] = [];
    bus.on('action.updated', (p) => {
      seen.push(p);
    });
    queueActionEvent(
      { events, incidentId: 'i', actorId: 'a', occurredAt: new Date('2026-12-03T10:00:00.000Z') },
      'action.updated',
      { actionId: 'x', ownerId: 'o', type: 'FOLLOW_UP', status: 'DONE', fields: ['status'] },
    );
    expect(events.size).toBe(1);
    expect(seen).toEqual([]);
    events.flush(bus);
    expect(seen).toEqual([
      {
        incidentId: 'i',
        actorId: 'a',
        occurredAt: '2026-12-03T10:00:00.000Z',
        actionId: 'x',
        ownerId: 'o',
        type: 'FOLLOW_UP',
        status: 'DONE',
        fields: ['status'],
      },
    ]);
  });
});
