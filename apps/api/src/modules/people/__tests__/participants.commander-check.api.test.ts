import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestApp } from '../../../../test/helpers/app';
import { API, loginAs } from '../../../../test/helpers/auth';
import { disconnect, truncateAll } from '../../../../test/helpers/db';
import { addParticipant, insertIncident } from '../../../../test/helpers/incidents';
import type { PeopleWorld } from '../../../../test/helpers/people';
import { createPeopleWorld } from '../../../../test/helpers/people';
import { createUser } from '../../../../test/helpers/users';

// No commanderCheck option: the app uses the real one (participantService.listOpenIncidentsCommandedBy).
const { app } = createTestApp();

let w: PeopleWorld;
beforeEach(async () => {
  await truncateAll();
  w = await createPeopleWorld();
});
afterAll(disconnect);

describe('T-E.5 real CommanderCheck wired into auth', () => {
  it('TC-E.5-01 deactivating the IC of two open incidents lists both numbers', async () => {
    const admin = await loginAs(app, w.admin);
    const res = await admin.post(`${API}/users/${w.ic.id}/deactivate`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('USER_IS_COMMANDER');
    expect(res.body.error.details.incidents).toEqual([
      { id: w.inc.id, number: w.inc.number },
      { id: w.resolvedInc.id, number: w.resolvedInc.number },
    ]);
  });

  it('TC-E.5-02 the IC of only a CLOSED incident can be deactivated', async () => {
    const closedOnly = await createUser();
    await insertIncident({ commanderId: closedOnly.id, status: 'CLOSED', closedAt: new Date() });
    await addParticipant(w.inc.id, closedOnly.id, 'OBSERVER');
    const admin = await loginAs(app, w.admin);
    const res = await admin.post(`${API}/users/${closedOnly.id}/deactivate`);
    expect(res.status).toBe(200);
    expect(res.body.isActive).toBe(false);
  });

  it('TC-E.5-03 createTestApp({ commanderCheck }) uses the stub', async () => {
    const stub = { listOpenIncidentsCommandedBy: vi.fn(async () => []) };
    const stubbed = createTestApp({ commanderCheck: stub });
    const admin = await loginAs(stubbed.app, w.admin);
    const res = await admin.post(`${API}/users/${w.ic.id}/deactivate`);
    expect(res.status).toBe(200);
    expect(stub.listOpenIncidentsCommandedBy).toHaveBeenCalled();
  });
});
