import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { disconnect, testPrisma, truncateAll } from '../../../../test/helpers/db';
import { insertIncident } from '../../../../test/helpers/incidents';
import { createUser } from '../../../../test/helpers/users';
import { createIncidentService } from '../incidents.service';

const prisma = testPrisma();
const incidents = createIncidentService({ prisma });

beforeEach(truncateAll);
afterAll(disconnect);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A promise you resolve from outside, to hold a transaction open on purpose. */
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('getIncidentOrThrow', () => {
  it('TC-3.2-01 returns the slim incident with a readable number', async () => {
    const ic = await createUser();
    const inc = await insertIncident({ commanderId: ic.id, title: 'DB down', severity: 'SEV2' });
    expect(await incidents.getIncidentOrThrow(inc.id)).toEqual({
      id: inc.id,
      number: 'INC-0001',
      title: 'DB down',
      severity: 'SEV2',
      status: 'INVESTIGATING',
      createdAt: inc.createdAt,
      resolvedAt: null,
      closedAt: null,
    });
  });

  it('TC-3.2-02 an unknown incident is 404 NOT_FOUND', async () => {
    await expect(incidents.getIncidentOrThrow(randomUUID())).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  });

  it('reads inside the given transaction', async () => {
    const ic = await createUser();
    const inc = await insertIncident({ commanderId: ic.id });
    const read = await prisma.$transaction(async (tx) => {
      await tx.incident.update({ where: { id: inc.id }, data: { title: 'Renamed in tx' } });
      return incidents.getIncidentOrThrow(inc.id, { tx });
    });
    expect(read.title).toBe('Renamed in tx');
  });
});

describe('assertWritable', () => {
  it('TC-3.2-03 returns the incident when open and 409 INCIDENT_CLOSED when closed', async () => {
    const ic = await createUser();
    const open = await insertIncident({ commanderId: ic.id, status: 'MONITORING' });
    const closed = await insertIncident({ commanderId: ic.id, status: 'CLOSED', closedAt: new Date() });

    const got = await prisma.$transaction((tx) => incidents.assertWritable(tx, open.id));
    expect(got.id).toBe(open.id);
    await expect(prisma.$transaction((tx) => incidents.assertWritable(tx, closed.id))).rejects.toMatchObject({
      status: 409,
      code: 'INCIDENT_CLOSED',
    });
  });

  it('lockForUpdate on an unknown incident is 404', async () => {
    await expect(
      prisma.$transaction((tx) => incidents.lockForUpdate(tx, randomUUID())),
    ).rejects.toMatchObject({
      status: 404,
    });
  });

  it('lockForUpdate does not check the status', async () => {
    const ic = await createUser();
    const closed = await insertIncident({ commanderId: ic.id, status: 'CLOSED', closedAt: new Date() });
    const got = await prisma.$transaction((tx) => incidents.lockForUpdate(tx, closed.id));
    expect(got.status).toBe('CLOSED');
  });
});

describe('the row lock (IN-R14)', () => {
  it('TC-3.2-04 a second transaction waits until the first commits', async () => {
    const ic = await createUser();
    const inc = await insertIncident({ commanderId: ic.id, status: 'MONITORING' });
    const aHasLock = deferred();
    const releaseA = deferred();

    const a = prisma.$transaction(async (tx) => {
      await incidents.lockForUpdate(tx, inc.id);
      aHasLock.resolve();
      await releaseA.promise;
    });
    await aHasLock.promise;

    let bDone = false;
    const b = prisma
      .$transaction((tx) => incidents.assertWritable(tx, inc.id))
      .then((r) => {
        bDone = true;
        return r;
      });
    await sleep(400);
    expect(bDone).toBe(false);

    releaseA.resolve();
    await a;
    expect((await b).id).toBe(inc.id);
    expect(bDone).toBe(true);
  });

  it('TC-3.2-05 a transaction that waited sees a Close committed meanwhile: 409 INCIDENT_CLOSED', async () => {
    const ic = await createUser();
    const inc = await insertIncident({ commanderId: ic.id, status: 'RESOLVED', resolvedAt: new Date() });
    const aHasLock = deferred();
    const releaseA = deferred();

    const a = prisma.$transaction(async (tx) => {
      await incidents.lockForUpdate(tx, inc.id);
      await tx.incident.update({ where: { id: inc.id }, data: { status: 'CLOSED', closedAt: new Date() } });
      aHasLock.resolve();
      await releaseA.promise;
    });
    await aHasLock.promise;

    const b = prisma.$transaction((tx) => incidents.assertWritable(tx, inc.id));
    const bOutcome = b.then(
      () => 'ok',
      (err: { code?: string }) => err.code,
    );
    await sleep(300);
    releaseA.resolve();
    await a;
    expect(await bOutcome).toBe('INCIDENT_CLOSED');
  });
});

describe('canView', () => {
  it('TC-3.2-06 any logged-in user can view an existing incident; an unknown one is NOT_FOUND', async () => {
    const [ic, outsider] = [await createUser(), await createUser()];
    const inc = await insertIncident({ commanderId: ic.id });
    expect(await incidents.canView(outsider.id, inc.id)).toBe('OK');
    expect(await incidents.canView(outsider.id, randomUUID())).toBe('NOT_FOUND');
  });
});
