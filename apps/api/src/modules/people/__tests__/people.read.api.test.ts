import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import { addParticipant, insertIncident } from '../../../../test/helpers/incidents';
import { createUser } from '../../../../test/helpers/users';
import { createParticipantService } from '../index';

const { prisma, services } = createTestApp();
const participants = createParticipantService({ prisma, userService: services.userService });

beforeEach(truncateAll);
afterAll(disconnect);

describe('addInitialCommander (UC-11)', () => {
  it('TC-2.2-01 inserts one COMMANDER row and writes no timeline entry', async () => {
    const ic = await createUser();
    const inc = await insertIncident({ declaredById: ic.id });
    await prisma.$transaction((tx) => participants.addInitialCommander(tx, inc.id, ic.id));
    const rows = await prisma.participant.findMany({ where: { incidentId: inc.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: ic.id, role: 'COMMANDER' });
    expect(await prisma.timelineEntry.count()).toBe(0);
  });

  it('TC-2.2-02 a rolled-back transaction leaves no row', async () => {
    const ic = await createUser();
    const inc = await insertIncident({ declaredById: ic.id });
    await expect(
      prisma.$transaction(async (tx) => {
        await participants.addInitialCommander(tx, inc.id, ic.id);
        throw new Error('roll back');
      }),
    ).rejects.toThrow('roll back');
    expect(await prisma.participant.count()).toBe(0);
  });

  it('refuses a deactivated user with 409 USER_INACTIVE', async () => {
    const gone = await createUser({ isActive: false });
    const inc = await insertIncident({ declaredById: gone.id });
    await expect(
      prisma.$transaction((tx) => participants.addInitialCommander(tx, inc.id, gone.id)),
    ).rejects.toMatchObject({ status: 409, code: 'USER_INACTIVE' });
  });

  it('a second commander for the same incident fails on the unique index (programming error)', async () => {
    const [a, b] = [await createUser(), await createUser()];
    const inc = await insertIncident({ commanderId: a.id });
    await expect(
      prisma.$transaction((tx) => participants.addInitialCommander(tx, inc.id, b.id)),
    ).rejects.toMatchObject({ code: 'P2002' });
  });
});

describe('getRole', () => {
  it('TC-2.2-03 returns the role, or null for a non-participant (no throw)', async () => {
    const [ic, responder, outsider] = [await createUser(), await createUser(), await createUser()];
    const inc = await insertIncident({ commanderId: ic.id });
    await addParticipant(inc.id, responder.id, 'RESPONDER');
    expect(await participants.getRole(inc.id, ic.id)).toBe('COMMANDER');
    expect(await participants.getRole(inc.id, responder.id)).toBe('RESPONDER');
    expect(await participants.getRole(inc.id, outsider.id)).toBeNull();
  });

  it('TC-2.2-04 works on a CLOSED incident', async () => {
    const ic = await createUser();
    const inc = await insertIncident({ commanderId: ic.id, status: 'CLOSED', closedAt: new Date() });
    expect(await participants.getRole(inc.id, ic.id)).toBe('COMMANDER');
  });

  it('reads inside the given transaction', async () => {
    const ic = await createUser();
    const inc = await insertIncident({ declaredById: ic.id });
    const role = await prisma.$transaction(async (tx) => {
      await participants.addInitialCommander(tx, inc.id, ic.id);
      return participants.getRole(inc.id, ic.id, { tx });
    });
    expect(role).toBe('COMMANDER');
  });
});

describe('requireIncidentRole', () => {
  it('returns the role when it is listed', async () => {
    const ic = await createUser();
    const inc = await insertIncident({ commanderId: ic.id });
    await expect(participants.requireIncidentRole(inc.id, ic.id, ['COMMANDER', 'RESPONDER'])).resolves.toBe(
      'COMMANDER',
    );
  });

  it('TC-2.2-05 403 FORBIDDEN with requiredRoles and actualRole', async () => {
    const [ic, responder] = [await createUser(), await createUser()];
    const inc = await insertIncident({ commanderId: ic.id });
    await addParticipant(inc.id, responder.id, 'RESPONDER');
    await expect(participants.requireIncidentRole(inc.id, responder.id, ['COMMANDER'])).rejects.toMatchObject(
      {
        status: 403,
        code: 'FORBIDDEN',
        details: { requiredRoles: ['COMMANDER'], actualRole: 'RESPONDER' },
      },
    );
  });

  it('TC-2.2-06 an Admin with no incident role is refused (no Admin bypass)', async () => {
    const admin = await createUser({ role: 'ADMIN' });
    const ic = await createUser();
    const inc = await insertIncident({ commanderId: ic.id });
    await expect(participants.requireIncidentRole(inc.id, admin.id, ['COMMANDER'])).rejects.toMatchObject({
      status: 403,
      details: { requiredRoles: ['COMMANDER'], actualRole: null },
    });
  });

  it('does no status check: a CLOSED incident still returns the role', async () => {
    const ic = await createUser();
    const inc = await insertIncident({ commanderId: ic.id, status: 'CLOSED', closedAt: new Date() });
    await expect(participants.requireIncidentRole(inc.id, ic.id, ['COMMANDER'])).resolves.toBe('COMMANDER');
  });
});

describe('getCommander / getCommanders', () => {
  it('TC-2.2-07 getCommander returns the summary of a later deactivated IC', async () => {
    const ic = await createUser({ name: 'Ida IC' });
    const inc = await insertIncident({ commanderId: ic.id });
    await prisma.user.update({ where: { id: ic.id }, data: { isActive: false } });
    expect(await participants.getCommander(inc.id)).toEqual({ id: ic.id, name: 'Ida IC', email: ic.email });
  });

  it('getCommander on an incident without an IC is a broken invariant (500)', async () => {
    const inc = await insertIncident();
    await expect(participants.getCommander(inc.id)).rejects.toThrow('no commander');
  });

  it('TC-2.2-08 getCommanders maps 3 incidents with at most 2 queries', async () => {
    const users = [await createUser(), await createUser(), await createUser()];
    const incidents = [
      await insertIncident({ commanderId: users[0]!.id }),
      await insertIncident({ commanderId: users[1]!.id }),
      await insertIncident({ commanderId: users[2]!.id }),
    ];
    const participantSpy = vi.spyOn(prisma.participant, 'findMany');
    const userSpy = vi.spyOn(prisma.user, 'findMany');
    const map = await participants.getCommanders(incidents.map((i) => i.id));
    expect(map.size).toBe(3);
    expect(map.get(incidents[1]!.id)?.id).toBe(users[1]!.id);
    expect(participantSpy.mock.calls.length + userSpy.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('getCommanders with no IDs makes no query', async () => {
    const spy = vi.spyOn(prisma.participant, 'findMany');
    expect((await participants.getCommanders([])).size).toBe(0);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('listOpenIncidentsCommandedBy', () => {
  it('TC-2.2-09 lists the non-CLOSED incidents the user commands, with readable numbers', async () => {
    const [ic, other] = [await createUser(), await createUser()];
    const open1 = await insertIncident({ commanderId: ic.id, status: 'INVESTIGATING' });
    const open2 = await insertIncident({ commanderId: ic.id, status: 'RESOLVED', resolvedAt: new Date() });
    await insertIncident({ commanderId: ic.id, status: 'CLOSED', closedAt: new Date() });
    const notIc = await insertIncident({ commanderId: other.id });
    await addParticipant(notIc.id, ic.id, 'RESPONDER');

    const list = await participants.listOpenIncidentsCommandedBy(ic.id);
    expect(list).toEqual([
      { id: open1.id, number: open1.number },
      { id: open2.id, number: open2.number },
    ]);
    expect(list[0]!.number).toMatch(/^INC-\d{4}$/);
  });

  it('reads inside the given transaction', async () => {
    const ic = await createUser();
    const inc = await insertIncident({ declaredById: ic.id });
    const list = await prisma.$transaction(async (tx) => {
      await participants.addInitialCommander(tx, inc.id, ic.id);
      return participants.listOpenIncidentsCommandedBy(ic.id, { tx });
    });
    expect(list).toEqual([{ id: inc.id, number: inc.number }]);
  });
});
