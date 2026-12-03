import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import { API, loginAs } from '../../../../test/helpers/auth';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import { addParticipant, insertIncident } from '../../../../test/helpers/incidents';
import type { Fixtures } from '../../../../test/helpers/users';
import { createFixtures, createUser } from '../../../../test/helpers/users';

// No commanderCheck option: the app uses the real one (participantService.listOpenIncidentsCommandedBy).
const { app, prisma } = createTestApp();

let f: Fixtures;

beforeEach(async () => {
  await truncateAll();
  f = await createFixtures();
});
afterAll(disconnect);

describe('real CommanderCheck (AU-R15)', () => {
  it('TC-2.4-01 an Admin cannot deactivate the IC of an open incident; the number is listed', async () => {
    const ic = await createUser();
    const inc = await insertIncident({ commanderId: ic.id, status: 'INVESTIGATING' });
    const admin = await loginAs(app, f.admin);

    const res = await admin.post(`${API}/users/${ic.id}/deactivate`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('USER_IS_COMMANDER');
    expect(res.body.error.details.incidents).toEqual([{ id: inc.id, number: 'INC-0001' }]);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ic.id } })).isActive).toBe(true);
  });

  it('TC-2.4-02 the IC of only a CLOSED incident can be deactivated', async () => {
    const ic = await createUser();
    await insertIncident({ commanderId: ic.id, status: 'CLOSED', closedAt: new Date() });
    const admin = await loginAs(app, f.admin);

    const res = await admin.post(`${API}/users/${ic.id}/deactivate`);
    expect(res.status).toBe(200);
    expect(res.body.isActive).toBe(false);
  });

  it('TC-2.4-03 a Responder (not IC anywhere) can be deactivated', async () => {
    const [ic, responder] = [await createUser(), await createUser()];
    const inc = await insertIncident({ commanderId: ic.id });
    await addParticipant(inc.id, responder.id, 'RESPONDER');
    const admin = await loginAs(app, f.admin);

    const res = await admin.post(`${API}/users/${responder.id}/deactivate`);
    expect(res.status).toBe(200);
  });
});
