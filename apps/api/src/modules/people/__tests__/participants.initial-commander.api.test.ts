import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import { loginAs } from '../../../../test/helpers/auth';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import { declareAs, insertIncident } from '../../../../test/helpers/incidents';
import type { PeopleWorld } from '../../../../test/helpers/people';
import { captureEvents, createPeopleWorld, timelineOf } from '../../../../test/helpers/people';
import { createCatalog } from '../../../../test/helpers/services';
import { createParticipantService } from '../index';

const { app, prisma, services, eventBus } = createTestApp();
const participants = createParticipantService({ prisma, userService: services.userService });

let w: PeopleWorld;
beforeEach(async () => {
  await truncateAll();
  w = await createPeopleWorld();
});
afterAll(disconnect);

describe('T-E.4 addInitialCommander', () => {
  it('TC-E.4-01 one COMMANDER row, no people timeline entry, no people event', async () => {
    const capture = captureEvents(eventBus);
    const inc2 = await insertIncident({ declaredById: w.outsider.id });
    await prisma.$transaction((tx) => participants.addInitialCommander(tx, inc2.id, w.outsider.id));
    const rows = await prisma.participant.findMany({ where: { incidentId: inc2.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: w.outsider.id, role: 'COMMANDER' });
    expect(await timelineOf(inc2.id)).toEqual([]);
    expect(capture.events).toEqual([]);
  });

  it('TC-E.4-02 a rolled-back transaction leaves no row', async () => {
    const inc2 = await insertIncident({ declaredById: w.outsider.id });
    await expect(
      prisma.$transaction(async (tx) => {
        await participants.addInitialCommander(tx, inc2.id, w.outsider.id);
        throw new Error('roll back');
      }),
    ).rejects.toThrow('roll back');
    expect(await prisma.participant.count({ where: { incidentId: inc2.id } })).toBe(0);
  });

  it('TC-E.4-03 a second call for the same incident throws and leaves one row', async () => {
    const inc2 = await insertIncident({ declaredById: w.outsider.id });
    await prisma.$transaction((tx) => participants.addInitialCommander(tx, inc2.id, w.outsider.id));
    await expect(
      prisma.$transaction((tx) => participants.addInitialCommander(tx, inc2.id, w.resp.id)),
    ).rejects.toThrow();
    expect(await prisma.participant.count({ where: { incidentId: inc2.id } })).toBe(1);
  });

  it('TC-E.4-04 an inactive user is refused with 409 USER_INACTIVE and no row', async () => {
    const inc2 = await insertIncident({ declaredById: w.outsider.id });
    await expect(
      prisma.$transaction((tx) => participants.addInitialCommander(tx, inc2.id, w.inactive.id)),
    ).rejects.toMatchObject({ status: 409, code: 'USER_INACTIVE' });
    expect(await prisma.participant.count({ where: { incidentId: inc2.id } })).toBe(0);
  });

  it('TC-E.4-05 declaring through the endpoint makes the declarer COMMANDER and names them on the timeline', async () => {
    const c = await createCatalog();
    const agent = await loginAs(app, w.outsider);
    const res = await declareAs(agent, { serviceIds: [c.svcA.id] });
    expect(res.status).toBe(201);
    const incidentId = res.body.id as string;
    expect((await participants.getCommander(incidentId)).id).toBe(w.outsider.id);
    const [declared] = await timelineOf(incidentId, ['INCIDENT_DECLARED']);
    expect(declared?.details).toMatchObject({ commander: { id: w.outsider.id, name: w.outsider.name } });
  });
});
