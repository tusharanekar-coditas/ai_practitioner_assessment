import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import type { TestAgent } from '../../../../test/helpers/auth';
import { API, loginAs } from '../../../../test/helpers/auth';
import {
  RACE_RUNS,
  createGate,
  holdTransaction,
  inParallel,
  seededRandom,
  settle,
} from '../../../../test/helpers/concurrency';
import { disconnect, testPrisma, truncateAll } from '../../../../test/helpers/db';
import { addParticipant, insertIncident } from '../../../../test/helpers/incidents';
import type { PeopleWorld } from '../../../../test/helpers/people';
import { captureEvents, createPeopleWorld, timelineOf } from '../../../../test/helpers/people';
import type { TestUser } from '../../../../test/helpers/users';
import type { CommanderCheck } from '../../auth/ports/commander-check';
import { createParticipantService } from '../index';

// Race tests need a real Postgres: they depend on row locks and Serializable conflicts (PE-R14, PE-R18).

// The commander check the app uses is the real one, wrapped so a test can pause a deactivation right after the check.
let afterCheck: (() => Promise<void>) | undefined;
const real: { check?: CommanderCheck } = {};
const wrapped: CommanderCheck = {
  async listOpenIncidentsCommandedBy(userId, opts) {
    const result = await real.check!.listOpenIncidentsCommandedBy(userId, opts);
    const hook = afterCheck;
    afterCheck = undefined; // pause once: the retry must not pause again
    if (hook) await hook();
    return result;
  },
};

const t = createTestApp({ commanderCheck: wrapped });
const { app, eventBus } = t;
const prisma = testPrisma();
real.check = createParticipantService({ prisma, userService: t.services.userService });
const capture = captureEvents(eventBus);

const PEOPLE_TYPES = [
  'PARTICIPANT_JOINED',
  'PARTICIPANT_ADDED',
  'PARTICIPANT_ROLE_CHANGED',
  'PARTICIPANT_LEFT',
  'PARTICIPANT_REMOVED',
  'COMMANDER_CHANGED',
];

let w: PeopleWorld;
beforeEach(async () => {
  afterCheck = undefined;
  await truncateAll();
  w = await createPeopleWorld();
  capture.clear();
});
afterAll(disconnect);

const url = (incidentId: string, rest: string) => `${API}/incidents/${incidentId}${rest}`;

/** Fresh world per run, so every run starts from the same state. */
async function eachRun(body: () => Promise<void>) {
  for (let run = 0; run < RACE_RUNS; run++) {
    if (run > 0) {
      await truncateAll();
      w = await createPeopleWorld();
      capture.clear();
    }
    await body();
  }
}

const statusOf = <T extends { status: number }>(r: PromiseSettledResult<T>): number =>
  r.status === 'fulfilled' ? r.value.status : -1;

const count = (incidentId: string, role: 'COMMANDER' | 'COMMS_LEAD') =>
  prisma.participant.count({ where: { incidentId, role } });

describe('races on one incident (PE-R14)', () => {
  it('TC-1.10-01 two hand-offs from the IC at once: one 200, one 403', async () => {
    await eachRun(async () => {
      const ic = await loginAs(app, w.ic);
      const [a, b] = await inParallel(
        () => ic.post(url(w.inc.id, '/commander')).send({ userId: w.resp.id }),
        () => ic.post(url(w.inc.id, '/commander')).send({ userId: w.obs.id }),
      );
      expect([statusOf(a), statusOf(b)].sort()).toEqual([200, 403]);
      expect(await count(w.inc.id, 'COMMANDER')).toBe(1);
      expect(await timelineOf(w.inc.id, ['COMMANDER_CHANGED'])).toHaveLength(1);
    });
  });

  it('TC-1.10-02 an IC hand-off and an Admin reassign at once end with exactly one IC and consistent entries', async () => {
    // Spec: "both succeed in commit order". If the Admin commits first the IC is no longer IC, so the hand-off
    // is re-checked and gets 403; if the IC commits first both succeed. Both outcomes are in commit order.
    await eachRun(async () => {
      const [ic, admin] = [await loginAs(app, w.ic), await loginAs(app, w.admin)];
      const [h, r] = await inParallel(
        () => ic.post(url(w.inc.id, '/commander')).send({ userId: w.resp.id }),
        () => admin.post(url(w.inc.id, '/commander')).send({ userId: w.obs.id }),
      );
      expect(statusOf(r)).toBe(200);
      expect([200, 403]).toContain(statusOf(h));
      expect(await count(w.inc.id, 'COMMANDER')).toBe(1);
      const changes = await timelineOf(w.inc.id, ['COMMANDER_CHANGED']);
      expect(changes).toHaveLength(statusOf(h) === 200 ? 2 : 1);
      expect(capture.withPrefix('participant.commander-changed')).toHaveLength(changes.length);
    });
  });

  it('TC-1.10-03 add as COMMS_LEAD and set another to COMMS_LEAD at once: one wins, one COMMS_LEAD_TAKEN', async () => {
    await eachRun(async () => {
      const ic = await loginAs(app, w.ic);
      const [a, b] = await inParallel(
        () => ic.post(url(w.inc.id, '/participants')).send({ userId: w.outsider.id, role: 'COMMS_LEAD' }),
        () => ic.patch(url(w.inc.id, `/participants/${w.resp.id}`)).send({ role: 'COMMS_LEAD' }),
      );
      const statuses = [statusOf(a), statusOf(b)].sort();
      const codes = [a, b].flatMap((r) =>
        r.status === 'fulfilled' && r.value.status === 409 ? [r.value.body.error.code] : [],
      );
      expect(codes).toEqual(['COMMS_LEAD_TAKEN']);
      expect(statuses.filter((s) => s === 409)).toHaveLength(1);
      expect(statuses.filter((s) => s === 200 || s === 201)).toHaveLength(1);
      expect(await count(w.inc.id, 'COMMS_LEAD')).toBe(1);
    });
  });

  it('TC-1.10-04 two joins from one user at once: one 201, one 409 ALREADY_PARTICIPANT', async () => {
    await eachRun(async () => {
      const [a1, a2] = [await loginAs(app, w.outsider), await loginAs(app, w.outsider)];
      const [a, b] = await inParallel(
        () => a1.post(url(w.inc.id, '/participants/me')).send({ role: 'RESPONDER' }),
        () => a2.post(url(w.inc.id, '/participants/me')).send({ role: 'RESPONDER' }),
      );
      expect([statusOf(a), statusOf(b)].sort()).toEqual([201, 409]);
      expect(await prisma.participant.count({ where: { incidentId: w.inc.id, userId: w.outsider.id } })).toBe(
        1,
      );
    });
  });

  it('TC-1.10-05 a join racing the Close never commits after the Close', async () => {
    await eachRun(async () => {
      // Resolved SEV3 with the same people: the early close gate passes SEV3 and SEV4.
      const inc = await insertIncident({ commanderId: w.ic.id, status: 'RESOLVED', resolvedAt: new Date() });
      const [ic, outsider] = [await loginAs(app, w.ic), await loginAs(app, w.outsider)];
      const [close, join] = await inParallel(
        () => ic.post(url(inc.id, '/status')).send({ status: 'CLOSED' }),
        () => outsider.post(url(inc.id, '/participants/me')).send({ role: 'OBSERVER' }),
      );
      expect(statusOf(close)).toBe(200);
      const joined = statusOf(join);
      expect([201, 409]).toContain(joined);
      const row = await prisma.participant.findUnique({
        where: { incidentId_userId: { incidentId: inc.id, userId: w.outsider.id } },
      });
      const entries = await timelineOf(inc.id, ['PARTICIPANT_JOINED', 'STATUS_CHANGED']);
      if (joined === 201) {
        // The join committed first: its entry comes before the status change.
        expect(row).not.toBeNull();
        expect(entries.map((e) => e.type)).toEqual(['PARTICIPANT_JOINED', 'STATUS_CHANGED']);
      } else {
        expect(row).toBeNull();
        expect(entries.map((e) => e.type)).toEqual(['STATUS_CHANGED']);
      }
    });
  });
});

type PrismaTx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/** Makes `toId` the IC inside `tx` the way a hand-off does (demote first, so the one-IC index never sees two). */
async function makeCommander(tx: PrismaTx, fromId: string, toId: string) {
  await tx.participant.update({
    where: { incidentId_userId: { incidentId: w.inc.id, userId: fromId } },
    data: { role: 'RESPONDER' },
  });
  await tx.participant.update({
    where: { incidentId_userId: { incidentId: w.inc.id, userId: toId } },
    data: { role: 'COMMANDER' },
  });
}

const deactivate = (agent: TestAgent, user: TestUser) =>
  agent.post(`${API}/users/${user.id}/deactivate`).then((r) => r);

describe('hand-off against deactivation (PE-R18, auth hooks of T-E.3)', () => {
  it('TC-E.3-05 D passes the commander check, H makes the user IC and commits, D retries and is refused', async () => {
    await eachRun(async () => {
      const admin = await loginAs(app, w.admin);
      const gate = createGate();
      afterCheck = () => gate.wait();
      const d = deactivate(admin, w.resp);
      await gate.reached;
      await prisma.$transaction(async (tx) => {
        await t.services.userService.lockActiveUser(tx, w.resp.id);
        await makeCommander(tx, w.ic.id, w.resp.id);
      });
      gate.release();
      const res = await d;
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('USER_IS_COMMANDER');
      expect((await prisma.user.findUniqueOrThrow({ where: { id: w.resp.id } })).isActive).toBe(true);
      expect(await count(w.inc.id, 'COMMANDER')).toBe(1);
    });
  });

  it('TC-E.3-06 H holds the user row uncommitted while D deactivates: D waits, then is refused', async () => {
    await eachRun(async () => {
      const admin = await loginAs(app, w.admin);
      const gate = createGate();
      const h = holdTransaction(prisma, gate, async (tx) => {
        await t.services.userService.lockActiveUser(tx, w.resp.id);
        await makeCommander(tx, w.ic.id, w.resp.id);
      });
      await gate.reached;
      const d = deactivate(admin, w.resp);
      await settle();
      gate.release();
      await h;
      const res = await d;
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('USER_IS_COMMANDER');
      expect((await prisma.user.findUniqueOrThrow({ where: { id: w.resp.id } })).isActive).toBe(true);
    });
  });

  it('TC-E.3-07 D has deactivated the user (uncommitted) while H locks them: H gets USER_INACTIVE', async () => {
    await eachRun(async () => {
      const gate = createGate();
      // D is simulated with a bare transaction: the real deactivate flow has no pause point after its UPDATE.
      const d = holdTransaction(prisma, gate, (tx) =>
        tx.user.update({ where: { id: w.resp.id }, data: { isActive: false, deactivatedAt: new Date() } }),
      );
      await gate.reached;
      const h = prisma
        .$transaction((tx) => t.services.userService.lockActiveUser(tx, w.resp.id))
        .then(
          () => null,
          (err: unknown) => err,
        );
      await settle();
      gate.release();
      await d;
      expect(await h).toMatchObject({ status: 409, code: 'USER_INACTIVE' });
      const user = await prisma.user.findUniqueOrThrow({ where: { id: w.resp.id } });
      expect(user.isActive).toBe(false);
      const asIc = await prisma.participant.count({
        where: { incidentId: w.inc.id, userId: w.resp.id, role: 'COMMANDER' },
      });
      expect(asIc).toBe(0);
    });
  });

  it('TC-1.10-06 a hand-off racing the deactivation of its target never leaves an inactive IC', async () => {
    await eachRun(async () => {
      const [ic, admin] = [await loginAs(app, w.ic), await loginAs(app, w.admin)];
      const [h, d] = await inParallel(
        () => ic.post(url(w.inc.id, '/commander')).send({ userId: w.resp.id }),
        () => deactivate(admin, w.resp),
      );
      const outcome = [statusOf(h), statusOf(d)];
      const codeOf = (r: PromiseSettledResult<{ status: number; body: { error?: { code: string } } }>) =>
        r.status === 'fulfilled' ? r.value.body.error?.code : undefined;
      // Hand-off won: 200 and the deactivation refused. Deactivation won: 200 and the hand-off refused.
      if (outcome[0] === 200) {
        expect(outcome[1]).toBe(409);
        expect(['USER_IS_COMMANDER', 'CONCURRENT_MODIFICATION']).toContain(codeOf(d));
      } else {
        expect(outcome).toEqual([409, 200]);
        expect(codeOf(h)).toBe('USER_INACTIVE');
      }
      const resp = await prisma.user.findUniqueOrThrow({ where: { id: w.resp.id } });
      const asIc = await prisma.participant.count({
        where: { incidentId: w.inc.id, userId: w.resp.id, role: 'COMMANDER' },
      });
      expect(!resp.isActive && asIc === 1).toBe(false);
      expect(await count(w.inc.id, 'COMMANDER')).toBe(1);
    });
  });
});

describe('random load (PE-R1, PE-R2, PE-R13)', () => {
  it('TC-1.10-07 50 random people requests from 6 users keep one IC, at most one Comms Lead, and entries match events', async () => {
    await addParticipant(w.inc.id, w.cl.id, 'RESPONDER', { addedById: w.ic.id });
    const callers = [w.ic, w.resp, w.resp2, w.obs, w.outsider, w.admin];
    const agents = new Map<string, TestAgent>();
    for (const u of callers) agents.set(u.id, await loginAs(app, u));
    const everyone = [...callers, w.cl, w.gone, w.inactive];
    const rnd = seededRandom(20261203);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
    const roles3 = ['COMMS_LEAD', 'RESPONDER', 'OBSERVER'] as const;

    const requests = Array.from({ length: 50 }, () => {
      const agent = agents.get(pick(callers).id)!;
      const target = pick(everyone);
      switch (Math.floor(rnd() * 6)) {
        case 0:
          return () =>
            agent.post(url(w.inc.id, '/participants/me')).send({ role: pick(['RESPONDER', 'OBSERVER']) });
        case 1:
          return () => agent.delete(url(w.inc.id, '/participants/me'));
        case 2:
          return () =>
            agent.post(url(w.inc.id, '/participants')).send({ userId: target.id, role: pick(roles3) });
        case 3:
          return () => agent.patch(url(w.inc.id, `/participants/${target.id}`)).send({ role: pick(roles3) });
        case 4:
          return () => agent.delete(url(w.inc.id, `/participants/${target.id}`));
        default:
          return () =>
            agent
              .post(url(w.inc.id, '/commander'))
              .send({ userId: target.id, formerCommanderRole: pick(roles3) });
      }
    });
    const results = await Promise.all(requests.map((r) => r().then((x) => x.status)));

    expect(results.filter((s) => s >= 500)).toEqual([]);
    expect(await count(w.inc.id, 'COMMANDER')).toBe(1);
    expect(await count(w.inc.id, 'COMMS_LEAD')).toBeLessThanOrEqual(1);
    const entries = await timelineOf(w.inc.id, PEOPLE_TYPES);
    const adminAdds = entries.filter(
      (e) => e.type === 'PARTICIPANT_ADDED' && e.details.role === 'COMMANDER',
    ).length;
    expect(capture.withPrefix('participant.')).toHaveLength(entries.length - adminAdds);
  });
});
