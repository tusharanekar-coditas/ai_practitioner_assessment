import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import { API, loginAs } from '../../../../test/helpers/auth';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import type { PeopleWorld } from '../../../../test/helpers/people';
import { createPeopleWorld } from '../../../../test/helpers/people';
import { createParticipantService } from '../index';

const { app, prisma, services } = createTestApp();
const participants = createParticipantService({ prisma, userService: services.userService });

const UNKNOWN_ID = '9b2f6c8e-4b52-4d1d-8f0a-1f2b3c4d5e6f';

let w: PeopleWorld;
beforeEach(async () => {
  await truncateAll();
  w = await createPeopleWorld();
});
afterAll(disconnect);

// TC-E.3-05..07 are race cases; they live in people.concurrency.api.test.ts (T-1.10), which owns the pause helper.
describe('T-E.3 auth hooks for PE-R18 (non-race cases)', () => {
  it('TC-E.3-01 lockActiveUser bumps users.updated_at', async () => {
    const before = (await prisma.user.findUniqueOrThrow({ where: { id: w.outsider.id } })).updatedAt;
    await new Promise((r) => setTimeout(r, 5));
    await prisma.$transaction((tx) => services.userService.lockActiveUser(tx, w.outsider.id));
    const after = (await prisma.user.findUniqueOrThrow({ where: { id: w.outsider.id } })).updatedAt;
    expect(after.getTime()).toBeGreaterThan(before.getTime());
  });

  it('TC-E.3-02 lockActiveUser: unknown user is 404, inactive user is 409 USER_INACTIVE', async () => {
    await expect(
      prisma.$transaction((tx) => services.userService.lockActiveUser(tx, UNKNOWN_ID)),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    await expect(
      prisma.$transaction((tx) => services.userService.lockActiveUser(tx, w.inactive.id)),
    ).rejects.toMatchObject({ status: 409, code: 'USER_INACTIVE' });
  });

  it('TC-E.3-03 the commander check reads inside the given transaction', async () => {
    const list = await prisma.$transaction(async (tx) => {
      await tx.participant.create({
        data: { incidentId: w.inc.id, userId: w.outsider.id, role: 'RESPONDER', addedById: w.outsider.id },
      });
      await tx.participant.update({
        where: { incidentId_userId: { incidentId: w.inc.id, userId: w.ic.id } },
        data: { role: 'RESPONDER' },
      });
      await tx.participant.update({
        where: { incidentId_userId: { incidentId: w.inc.id, userId: w.outsider.id } },
        data: { role: 'COMMANDER' },
      });
      const inside = await participants.listOpenIncidentsCommandedBy(w.outsider.id, { tx });
      const outside = await participants.listOpenIncidentsCommandedBy(w.outsider.id);
      expect(outside).toEqual([]);
      return inside;
    });
    expect(list).toEqual([{ id: w.inc.id, number: w.inc.number }]);
  });

  it('TC-E.3-04 a user who became IC cannot be deactivated (sequential order, PE-R18)', async () => {
    await prisma.$transaction(async (tx) => {
      await services.userService.lockActiveUser(tx, w.resp.id);
      await tx.participant.update({
        where: { incidentId_userId: { incidentId: w.inc.id, userId: w.ic.id } },
        data: { role: 'RESPONDER' },
      });
      await tx.participant.update({
        where: { incidentId_userId: { incidentId: w.inc.id, userId: w.resp.id } },
        data: { role: 'COMMANDER' },
      });
    });
    const admin = await loginAs(app, w.admin);
    const res = await admin.post(`${API}/users/${w.resp.id}/deactivate`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('USER_IS_COMMANDER');
    expect((await prisma.user.findUniqueOrThrow({ where: { id: w.resp.id } })).isActive).toBe(true);
  });
});
