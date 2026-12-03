import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import type { TestAgent } from '../../../../test/helpers/auth';
import { API, loginAs } from '../../../../test/helpers/auth';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import { addParticipant, declareAs, insertIncident } from '../../../../test/helpers/incidents';
import type { CatalogFixtures } from '../../../../test/helpers/services';
import { createCatalog } from '../../../../test/helpers/services';
import type { TestUser } from '../../../../test/helpers/users';
import { createUser } from '../../../../test/helpers/users';

const t = createTestApp();
const { app, prisma } = t;

let ic: TestUser;
let responder: TestUser;
let outsider: TestUser;
let admin: TestUser;
let c: CatalogFixtures;
let icAgent: TestAgent;
let outsiderAgent: TestAgent;

beforeEach(async () => {
  await truncateAll();
  ic = await createUser({ name: 'Ida IC' });
  responder = await createUser({ name: 'Rob Responder' });
  outsider = await createUser({ name: 'Otto Outsider' });
  admin = await createUser({ role: 'ADMIN', name: 'Ada Admin' });
  c = await createCatalog();
  icAgent = await loginAs(app, ic);
  outsiderAgent = await loginAs(app, outsider);
});
afterAll(disconnect);

describe('GET /incidents/:ref (UC-7)', () => {
  it('TC-3.4-01 an outsider reads the incident; viewer has no role and no rights', async () => {
    const inc = await insertIncident({ commanderId: ic.id, serviceIds: [c.svcA.id] });
    const res = await outsiderAgent.get(`${API}/incidents/${inc.id}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: inc.id,
      number: 'INC-0001',
      commander: { id: ic.id, name: 'Ida IC' },
      declaredBy: { id: ic.id },
      viewer: {
        role: null,
        canChangeSeverity: false,
        canChangeStatus: false,
        canEdit: false,
        allowedNextStatuses: [],
      },
    });
    expect(res.body.summary).toEqual(expect.any(String));
    expect(res.body.updatedAt).toEqual(expect.any(String));
  });

  it('TC-3.4-02 the readable number works in any case and with leading zeros', async () => {
    const inc = await insertIncident({ commanderId: ic.id });
    for (const ref of ['INC-0001', 'inc-1', 'INC-00001']) {
      const res = await outsiderAgent.get(`${API}/incidents/${ref}`);
      expect(res.status, ref).toBe(200);
      expect(res.body.id).toBe(inc.id);
    }
  });

  it('TC-3.4-03 an unknown number or UUID is 404 NOT_FOUND', async () => {
    for (const ref of ['INC-9999', randomUUID()]) {
      const res = await outsiderAgent.get(`${API}/incidents/${ref}`);
      expect(res.status, ref).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    }
  });

  it('TC-3.4-04 a malformed ref is 400 VALIDATION_ERROR before any incident query', async () => {
    const spy = vi.spyOn(prisma.incident, 'findUnique');
    const res = await outsiderAgent.get(`${API}/incidents/abc`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(spy).not.toHaveBeenCalled();
  });

  it('TC-3.4-05 the IC of a MONITORING incident has every right', async () => {
    const inc = await insertIncident({ commanderId: ic.id, status: 'MONITORING' });
    const res = await icAgent.get(`${API}/incidents/${inc.id}`);
    expect(res.body.viewer).toEqual({
      role: 'COMMANDER',
      canChangeSeverity: true,
      canChangeStatus: true,
      canEdit: true,
      allowedNextStatuses: ['RESOLVED', 'IDENTIFIED'],
    });
  });

  it('TC-3.4-06 a Responder can only edit', async () => {
    const inc = await insertIncident({ commanderId: ic.id });
    await addParticipant(inc.id, responder.id, 'RESPONDER');
    const agent = await loginAs(app, responder);
    const res = await agent.get(`${API}/incidents/${inc.id}`);
    expect(res.body.viewer).toMatchObject({
      role: 'RESPONDER',
      canChangeSeverity: false,
      canChangeStatus: false,
      canEdit: true,
    });
  });

  it('an Admin without an incident role gets no rights (OQ-7)', async () => {
    const inc = await insertIncident({ commanderId: ic.id });
    const agent = await loginAs(app, admin);
    const res = await agent.get(`${API}/incidents/${inc.id}`);
    expect(res.body.viewer).toMatchObject({ role: null, canEdit: false, canChangeStatus: false });
  });

  it('TC-3.4-07 on a CLOSED incident even the IC has no rights', async () => {
    const inc = await insertIncident({
      commanderId: ic.id,
      status: 'CLOSED',
      resolvedAt: new Date(),
      closedAt: new Date(),
    });
    const res = await icAgent.get(`${API}/incidents/${inc.id}`);
    expect(res.body.viewer).toEqual({
      role: 'COMMANDER',
      canChangeSeverity: false,
      canChangeStatus: false,
      canEdit: false,
      allowedNextStatuses: [],
    });
    expect(res.body.closedAt).toEqual(expect.any(String));
  });

  it('TC-3.4-08 deactivated IC and declarer are still shown by name', async () => {
    const inc = await insertIncident({ commanderId: ic.id });
    await prisma.user.update({ where: { id: ic.id }, data: { isActive: false } });
    const res = await outsiderAgent.get(`${API}/incidents/${inc.id}`);
    expect(res.status).toBe(200);
    expect(res.body.commander.name).toBe('Ida IC');
    expect(res.body.declaredBy.name).toBe('Ida IC');
  });

  it('TC-3.4-09 an archived linked service is present with isActive false', async () => {
    const inc = await insertIncident({ commanderId: ic.id, serviceIds: [c.svcA.id, c.svcOld.id] });
    const res = await outsiderAgent.get(`${API}/incidents/${inc.id}`);
    const old = res.body.services.find((s: { id: string }) => s.id === c.svcOld.id);
    expect(old).toMatchObject({ name: 'Legacy Reports', isActive: false });
  });

  it('TC-3.4-10 isActive is true for MONITORING and false for RESOLVED', async () => {
    const monitoring = await insertIncident({ commanderId: ic.id, status: 'MONITORING' });
    const resolved = await insertIncident({ commanderId: ic.id, status: 'RESOLVED', resolvedAt: new Date() });
    expect((await outsiderAgent.get(`${API}/incidents/${monitoring.id}`)).body.isActive).toBe(true);
    expect((await outsiderAgent.get(`${API}/incidents/${resolved.id}`)).body.isActive).toBe(false);
  });

  it('no session is 401', async () => {
    const inc = await insertIncident({ commanderId: ic.id });
    const res = await request(app).get(`${API}/incidents/${inc.id}`);
    expect(res.status).toBe(401);
  });
});

describe('renaming a catalog service (TC-3.1-16)', () => {
  it('the incident shows the new name, but its INCIDENT_DECLARED entry keeps the old one', async () => {
    const adminAgent = await loginAs(app, admin);
    const declared = await declareAs(icAgent, { serviceIds: [c.svcA.id] });
    expect(declared.status).toBe(201);

    const rename = await adminAgent.patch(`${API}/services/${c.svcA.id}`).send({ name: 'Checkout API v2' });
    expect(rename.status).toBe(200);

    const detail = await outsiderAgent.get(`${API}/incidents/${declared.body.id}`);
    expect(detail.body.services.map((s: { name: string }) => s.name)).toEqual(['Checkout API v2']);

    const entry = await prisma.timelineEntry.findFirstOrThrow({
      where: { incidentId: declared.body.id, type: 'INCIDENT_DECLARED' },
    });
    expect((entry.details as { services: { name: string }[] }).services[0]!.name).toBe('Checkout API');
  });
});
