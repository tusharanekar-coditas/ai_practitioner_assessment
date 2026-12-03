import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import { API, loginAs } from '../../../../test/helpers/auth';
import { disconnect, testPrisma, truncateAll } from '../../../../test/helpers/db';
import { addParticipant } from '../../../../test/helpers/incidents';
import type { PeopleWorld } from '../../../../test/helpers/people';
import { createPeopleWorld } from '../../../../test/helpers/people';

const { app } = createTestApp();
const prisma = testPrisma();

const UNKNOWN_ID = '9b2f6c8e-4b52-4d1d-8f0a-1f2b3c4d5e6f';

let w: PeopleWorld;
beforeEach(async () => {
  await truncateAll();
  w = await createPeopleWorld();
});
afterAll(disconnect);

/** Makes the order inside the Responder group explicit: resp is oldest, then resp2, then gone. */
async function setRoleSince() {
  const at = (h: number) => new Date(`2026-12-03T0${h}:00:00.000Z`);
  for (const [user, hour] of [
    [w.resp, 1],
    [w.resp2, 2],
    [w.gone, 3],
  ] as const) {
    await prisma.participant.update({
      where: { incidentId_userId: { incidentId: w.inc.id, userId: user.id } },
      data: { roleSince: at(hour) },
    });
  }
}

describe('GET /incidents/:incidentId/participants (UC-8)', () => {
  it('TC-1.5-01 needs a session', async () => {
    const res = await request(app).get(`${API}/incidents/${w.inc.id}/participants`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('TC-1.5-02 a malformed incident id is 400', async () => {
    const agent = await loginAs(app, w.outsider);
    const res = await agent.get(`${API}/incidents/abc/participants`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('TC-1.5-03 an unknown incident is 404', async () => {
    const agent = await loginAs(app, w.outsider);
    const res = await agent.get(`${API}/incidents/${UNKNOWN_ID}/participants`);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('TC-1.5-04 lists by role order, then roleSince, with the full view', async () => {
    await addParticipant(w.inc.id, w.cl.id, 'COMMS_LEAD', { addedById: w.ic.id });
    await setRoleSince();
    const agent = await loginAs(app, w.outsider);
    const res = await agent.get(`${API}/incidents/${w.inc.id}/participants`);
    expect(res.status).toBe(200);
    expect(res.body.items.map((i: { userId: string }) => i.userId)).toEqual([
      w.ic.id,
      w.cl.id,
      w.resp.id,
      w.resp2.id,
      w.gone.id,
      w.obs.id,
    ]);
    expect(res.body).toMatchObject({ total: 6, page: 1, pageSize: 20 });
    const cl = res.body.items[1];
    expect(Object.keys(cl).sort()).toEqual(
      ['addedBy', 'email', 'isActive', 'joinedAt', 'name', 'role', 'roleSince', 'userId'].sort(),
    );
    expect(cl).toMatchObject({
      userId: w.cl.id,
      name: w.cl.name,
      email: w.cl.email,
      isActive: true,
      role: 'COMMS_LEAD',
      addedBy: { id: w.ic.id, name: w.ic.name },
    });
    expect(new Date(cl.joinedAt).toISOString()).toBe(cl.joinedAt);
  });

  it('TC-1.5-05 a deactivated participant is listed with isActive false', async () => {
    const agent = await loginAs(app, w.outsider);
    const res = await agent.get(`${API}/incidents/${w.inc.id}/participants`);
    const gone = res.body.items.find((i: { userId: string }) => i.userId === w.gone.id);
    expect(gone.isActive).toBe(false);
  });

  it('TC-1.5-06 works on a CLOSED incident for a non-participant', async () => {
    const agent = await loginAs(app, w.outsider);
    const res = await agent.get(`${API}/incidents/${w.closedInc.id}/participants`);
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(5);
  });

  it('TC-1.5-07 paginates, and pageSize 101 is 400', async () => {
    const agent = await loginAs(app, w.outsider);
    const page = await agent.get(`${API}/incidents/${w.inc.id}/participants?pageSize=2`);
    expect(page.status).toBe(200);
    expect(page.body.items).toHaveLength(2);
    expect(page.body).toMatchObject({ total: 5, page: 1, pageSize: 2 });
    const page2 = await agent.get(`${API}/incidents/${w.inc.id}/participants?pageSize=2&page=3`);
    expect(page2.body.items).toHaveLength(1);
    const bad = await agent.get(`${API}/incidents/${w.inc.id}/participants?pageSize=101`);
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('TC-1.5-08 an unknown people route is still the JSON 404', async () => {
    const agent = await loginAs(app, w.outsider);
    const res = await agent.get(`${API}/incidents/${w.inc.id}/participants/me/extra`);
    expect(res.status).toBe(404);
  });
});
