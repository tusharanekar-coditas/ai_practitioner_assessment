import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

/**
 * Actions journeys (modules/actions/testcases.md TC-3.5-01 to TC-3.5-06). They run against the full stack
 * (`docker compose up` + `npm run db:seed`) with the seeded Admin and demo Members from `.env`
 * (Alice, Bob and Carol are used here).
 */
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.test';
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD ?? 'change-me-admin';
const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD ?? 'change-me-demo';
const ALICE = 'alice@example.test';
const BOB = 'bob@example.test';
const CAROL = 'carol@example.test';
const BASE_URL = process.env.E2E_BASE_URL ?? 'http://localhost:5173';

async function uiLogin(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
}

async function apiLogin(browser: Browser, email: string, password: string): Promise<APIRequestContext> {
  const context = await browser.newContext({ baseURL: BASE_URL });
  const res = await context.request.post('/api/v1/auth/login', { data: { email, password } });
  expect(res.status(), `API login as ${email}`).toBe(200);
  return context.request;
}

/** A page logged in as `email`, in its own browser context (its own session). */
async function pageFor(browser: Browser, email: string, password = DEMO_PASSWORD): Promise<Page> {
  const context = await browser.newContext({ baseURL: BASE_URL });
  const page = await context.newPage();
  await uiLogin(page, email, password);
  return page;
}

async function createService(admin: APIRequestContext) {
  const res = await admin.post('/api/v1/services', {
    data: { name: `E2E ${randomUUID().slice(0, 8)}`, owningTeam: 'E2E' },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { id: string; name: string };
}

async function declareViaApi(api: APIRequestContext, serviceIds: string[], title: string) {
  const res = await api.post('/api/v1/incidents', {
    data: { title, severity: 'SEV3', summary: 'Created by an end-to-end test', serviceIds },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { id: string; number: string };
}

async function userId(api: APIRequestContext, email: string): Promise<string> {
  const res = await api.get(`/api/v1/users?q=${encodeURIComponent(email)}&pageSize=5`);
  expect(res.status()).toBe(200);
  const body = (await res.json()) as { items: { id: string; email: string }[] };
  const found = body.items.find((u) => u.email === email);
  expect(found, `user ${email}`).toBeDefined();
  return found!.id;
}

async function joinViaApi(api: APIRequestContext, incidentId: string, role: 'RESPONDER' | 'OBSERVER') {
  const res = await api.post(`/api/v1/incidents/${incidentId}/participants/me`, { data: { role } });
  expect(res.status()).toBe(201);
}

async function createActionViaApi(
  api: APIRequestContext,
  incidentId: string,
  data: { title: string; type: 'MITIGATION' | 'FOLLOW_UP'; ownerId: string; dueDate?: string },
) {
  const res = await api.post(`/api/v1/incidents/${incidentId}/action-items`, { data });
  expect(res.status()).toBe(201);
  return (await res.json()) as { id: string };
}

const actionsPanel = (page: Page) => page.getByRole('region', { name: 'Actions' });
const rowOf = (scope: Page | ReturnType<typeof actionsPanel>, title: string) =>
  scope.getByRole('listitem').filter({ hasText: title });

test.describe('actions', () => {
  test('TC-3.5-01 to 03 a Responder adds a mitigation for Carol, Carol moves it to Done from My actions, the timeline agrees', async ({
    browser,
  }) => {
    const admin = await apiLogin(browser, ADMIN_EMAIL, ADMIN_PASSWORD);
    const service = await createService(admin);
    const alice = await apiLogin(browser, ALICE, DEMO_PASSWORD);
    const incident = await declareViaApi(alice, [service.id], 'E2E actions journey');
    const title = `Restart workers ${randomUUID().slice(0, 6)}`;

    // TC-3.5-01: Bob joins as a Responder and adds a Mitigation owned by Carol with a due date.
    const bobApi = await apiLogin(browser, BOB, DEMO_PASSWORD);
    await joinViaApi(bobApi, incident.id, 'RESPONDER');
    const bob = await pageFor(browser, BOB);
    await bob.goto(`/incidents/${incident.number}`);
    await bob.getByRole('button', { name: 'Add action' }).click();
    await bob.getByLabel('Title').fill(title);
    await bob.getByLabel('Owner').fill('carol');
    await bob.getByRole('button', { name: /Carol Demo/ }).click();
    await bob.getByLabel('Due date (optional)').fill('2099-01-02');
    await bob.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(rowOf(actionsPanel(bob), title)).toContainText('Open');
    await expect(rowOf(actionsPanel(bob), title)).toContainText('Carol Demo');

    // TC-3.5-02: Carol sees it in My actions, with the incident link.
    const carol = await pageFor(browser, CAROL);
    await carol.getByRole('link', { name: 'My actions' }).click();
    const myRow = carol.getByRole('row').filter({ hasText: title });
    await expect(myRow).toBeVisible();
    await expect(myRow.getByRole('link', { name: incident.number })).toBeVisible();

    // TC-3.5-03: In progress, then Done, from My actions (the "All" filter keeps the finished row visible).
    await carol.getByLabel('Status', { exact: true }).selectOption('ALL');
    await myRow.getByRole('combobox').selectOption('IN_PROGRESS');
    await expect(myRow).toContainText('In progress');
    await myRow.getByRole('combobox').selectOption('DONE');
    await expect(myRow).toContainText('Done');

    await carol.goto(`/incidents/${incident.number}`);
    const timeline = carol.getByRole('region', { name: 'Timeline' });
    await expect(timeline).toContainText(`Action created: "${title}"`);
    await expect(timeline.getByText(`Action "${title}" updated: status Open to In progress`)).toBeVisible();
    await expect(timeline.getByText(`Action "${title}" updated: status In progress to Done`)).toBeVisible();
  });

  test('TC-3.5-04 the seeded overdue action shows "Overdue" on My actions and on the incident panel', async ({
    browser,
  }) => {
    const bob = await pageFor(browser, BOB);
    await bob.getByRole('link', { name: 'My actions' }).click();
    const row = bob.getByRole('row').filter({ hasText: 'Resend the missed order confirmations' });
    await expect(row).toContainText('Overdue');
    await row.getByRole('link', { name: /^INC-/ }).click();
    await expect(rowOf(actionsPanel(bob), 'Resend the missed order confirmations')).toContainText('Overdue');
  });

  test('TC-3.5-05 an Observer sees the actions but has no Add, status menu or Edit', async ({ browser }) => {
    const admin = await apiLogin(browser, ADMIN_EMAIL, ADMIN_PASSWORD);
    const service = await createService(admin);
    const alice = await apiLogin(browser, ALICE, DEMO_PASSWORD);
    const incident = await declareViaApi(alice, [service.id], 'E2E observer actions');
    const carolId = await userId(alice, CAROL);
    await createActionViaApi(alice, incident.id, {
      title: 'Observed action',
      type: 'MITIGATION',
      ownerId: carolId,
    });
    const bobApi = await apiLogin(browser, BOB, DEMO_PASSWORD);
    await joinViaApi(bobApi, incident.id, 'OBSERVER');

    const bob = await pageFor(browser, BOB);
    await bob.goto(`/incidents/${incident.number}`);
    const panel = actionsPanel(bob);
    await expect(rowOf(panel, 'Observed action')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Add action' })).toHaveCount(0);
    await expect(panel.getByRole('combobox')).toHaveCount(0);
    await expect(panel.getByRole('button', { name: /^Edit/ })).toHaveCount(0);
  });

  test('TC-3.5-06 after Close the follow-up status still changes, the mitigation is read-only', async ({
    browser,
  }) => {
    const admin = await apiLogin(browser, ADMIN_EMAIL, ADMIN_PASSWORD);
    const service = await createService(admin);
    const alice = await apiLogin(browser, ALICE, DEMO_PASSWORD);
    const incident = await declareViaApi(alice, [service.id], 'E2E closed incident actions');
    const carolId = await userId(alice, CAROL);
    await createActionViaApi(alice, incident.id, {
      title: 'Closed mitigation',
      type: 'MITIGATION',
      ownerId: carolId,
    });
    await createActionViaApi(alice, incident.id, {
      title: 'Open follow-up',
      type: 'FOLLOW_UP',
      ownerId: carolId,
    });
    for (const status of ['IDENTIFIED', 'MONITORING', 'RESOLVED', 'CLOSED']) {
      const res = await alice.post(`/api/v1/incidents/${incident.id}/status`, { data: { status } });
      expect(res.status(), `status ${status}`).toBe(200);
    }

    const carol = await pageFor(browser, CAROL);
    await carol.goto(`/incidents/${incident.number}`);
    const panel = actionsPanel(carol);
    await expect(panel).toContainText('read-only');
    await expect(rowOf(panel, 'Closed mitigation').getByRole('combobox')).toHaveCount(0);
    await expect(panel.getByRole('button', { name: /^Edit/ })).toHaveCount(0);
    await rowOf(panel, 'Open follow-up').getByRole('combobox').selectOption('IN_PROGRESS');
    await expect(rowOf(panel, 'Open follow-up')).toContainText('In progress');
  });
});
