import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import type { PeopleWorld } from '../../../../test/helpers/people';
import { captureEvents, createPeopleWorld, timelineOf } from '../../../../test/helpers/people';
import { createParticipantWriteRunner, userRef } from '../index';
import { queueParticipantEvent } from '../people.events';

const t = createTestApp();
const { prisma, services, eventBus } = t;
const run = createParticipantWriteRunner({
  transactions: services.transactions,
  incidentService: services.incidentService,
  clock: services.clock,
  logger: services.logger,
});
const capture = captureEvents(eventBus);

let w: PeopleWorld;
beforeEach(async () => {
  await truncateAll();
  w = await createPeopleWorld();
  capture.clear();
  t.logs.lines.length = 0;
});
afterAll(disconnect);

/** A flow body that adds `outsider` as Responder, writes the entry and queues the event, like a real join. */
const joinBody = (w2: PeopleWorld) => async (ctx: Parameters<Parameters<typeof run>[2]>[0]) => {
  await ctx.tx.participant.create({
    data: {
      incidentId: ctx.incident.id,
      userId: w2.outsider.id,
      role: 'RESPONDER',
      addedById: w2.outsider.id,
    },
  });
  await services.timelineService.record(ctx.tx, {
    incidentId: ctx.incident.id,
    type: 'PARTICIPANT_JOINED',
    actorId: ctx.actor.id,
    occurredAt: ctx.now,
    details: { user: userRef(w2.outsider), role: 'RESPONDER' },
  });
  queueParticipantEvent(
    { events: ctx.events, incidentId: ctx.incident.id, actorId: ctx.actor.id, occurredAt: ctx.now },
    'participant.joined',
    { userId: w2.outsider.id, role: 'RESPONDER' },
  );
};

describe('runParticipantWrite (T-1.4)', () => {
  it('TC-1.4-01 a flow that throws leaves no row, no entry and no event', async () => {
    await expect(
      run(w.inc.id, w.outsider, async (ctx) => {
        await joinBody(w)(ctx);
        throw new Error('roll back');
      }),
    ).rejects.toThrow('roll back');
    expect(await prisma.participant.count({ where: { userId: w.outsider.id } })).toBe(0);
    expect(await timelineOf(w.inc.id)).toEqual([]);
    expect(capture.events).toEqual([]);
  });

  it('TC-1.4-02 a flow that succeeds emits its event once, and only after the commit', async () => {
    let seenAtEvent: Promise<number> | undefined;
    eventBus.on('participant.joined', () => {
      // Issued while the event fires: it sees the row only if the transaction has committed.
      seenAtEvent = prisma.participant.count({ where: { userId: w.outsider.id } });
    });
    await run(w.inc.id, w.outsider, joinBody(w));
    expect(await seenAtEvent).toBe(1);
    const joined = capture.events.filter((e) => e.event === 'participant.joined');
    expect(joined).toHaveLength(1);
    expect(joined[0]!.payload).toMatchObject({
      incidentId: w.inc.id,
      actorId: w.outsider.id,
      userId: w.outsider.id,
      role: 'RESPONDER',
    });
    expect(typeof joined[0]!.payload.occurredAt).toBe('string');
  });

  it('TC-1.4-03 a second COMMANDER row that slips past the checks becomes 409 CONCURRENT_UPDATE', async () => {
    await expect(
      run(w.inc.id, w.ic, async (ctx) => {
        await ctx.tx.participant.create({
          data: { incidentId: ctx.incident.id, userId: w.outsider.id, role: 'COMMANDER', addedById: w.ic.id },
        });
      }),
    ).rejects.toMatchObject({ status: 409, code: 'CONCURRENT_UPDATE' });
    expect(await prisma.participant.count({ where: { userId: w.outsider.id } })).toBe(0);
    const warn = t.logs.records().find((r) => r.level === 40);
    expect(warn).toMatchObject({ event: 'participant.concurrent-update', incidentId: w.inc.id });
  });

  it('TC-1.4-04 an unknown incident is 404 and the body never runs', async () => {
    let ran = false;
    await expect(
      run('9b2f6c8e-4b52-4d1d-8f0a-1f2b3c4d5e6f', w.ic, async () => {
        ran = true;
      }),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    expect(ran).toBe(false);
  });

  it('gives the body the locked incident, fresh participants and one instant', async () => {
    await run(w.inc.id, w.ic, async (ctx) => {
      expect(ctx.incident.id).toBe(w.inc.id);
      expect(ctx.ps.map((p) => p.role).filter((r) => r === 'COMMANDER')).toHaveLength(1);
      expect(ctx.ps.find((p) => p.userId === w.gone.id)?.isActive).toBe(false);
      expect(ctx.now).toBeInstanceOf(Date);
    });
  });

  it('TC-1.4-05 timelineService.record accepts the six people types with the spec details', async () => {
    const u = userRef(w.resp);
    const ic = userRef(w.ic);
    const inputs = [
      { type: 'PARTICIPANT_JOINED', details: { user: u, role: 'RESPONDER' } },
      { type: 'PARTICIPANT_ADDED', details: { user: u, role: 'COMMS_LEAD' } },
      { type: 'PARTICIPANT_ROLE_CHANGED', details: { user: u, from: 'RESPONDER', to: 'OBSERVER' } },
      { type: 'PARTICIPANT_LEFT', details: { user: u, role: 'RESPONDER' } },
      { type: 'PARTICIPANT_REMOVED', details: { user: u, role: 'OBSERVER' } },
      { type: 'COMMANDER_CHANGED', details: { from: ic, to: u, formerCommanderRole: 'RESPONDER' } },
    ] as const;
    await run(w.inc.id, w.ic, async (ctx) => {
      for (const input of inputs) {
        await services.timelineService.record(ctx.tx, {
          incidentId: ctx.incident.id,
          actorId: ctx.actor.id,
          ...input,
        } as never);
      }
    });
    const stored = await timelineOf(w.inc.id);
    expect(stored.map((e) => e.type)).toEqual(inputs.map((i) => i.type));
    expect(stored[5]!.details).toEqual({ from: ic, to: u, formerCommanderRole: 'RESPONDER' });
  });
});
