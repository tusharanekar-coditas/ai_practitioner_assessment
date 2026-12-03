import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

/**
 * People journeys (modules/people/testcases.md TC-2.6-01 to TC-2.6-04). They run against the full stack
 * (`docker compose up` + `npm run db:seed`) with the seeded Admin and demo Members from `.env`
 * (Alice, Bob and Carol are used here).
 */
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.test';
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD ?? 'change-me-admin';
const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD ?? 'change-me-demo';
const ALICE = 'alice@example.test';
const BOB = 'bob@example.test';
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

/** The group of the People panel with this heading, e.g. `Responders (1)`. */
const group = (page: Page, heading: string | RegExp) =>
  page
    .getByRole('region', { name: 'People' })
    .locator('div')
    .filter({ has: page.getByRole('heading', { name: heading }) });

test.describe('people', () => {
  test('TC-2.6-01 declare, join, add Comms Lead, hand off, leave: panel, header and timeline agree', async ({
    browser,
    page,
  }) => {
    const admin = await apiLogin(browser, ADMIN_EMAIL, ADMIN_PASSWORD);
    const service = await createService(admin);
    const aliceApi = await apiLogin(browser, ALICE, DEMO_PASSWORD);
    const incident = await declareViaApi(aliceApi, [service.id], 'E2E people journey');

    // Bob joins as a Responder.
    const bob = await pageFor(browser, BOB);
    await bob.goto(`/incidents/${incident.number}`);
    await bob.getByLabel('Join as').selectOption('RESPONDER');
    await bob.getByRole('button', { name: 'Join' }).click();
    await expect(group(bob, /Responders \(1\)/)).toContainText('Bob Demo');

    // Alice adds Carol as Comms Lead.
    await uiLogin(page, ALICE, DEMO_PASSWORD);
    await page.goto(`/incidents/${incident.number}`);
    await page.getByRole('button', { name: 'Add person' }).click();
    await page.getByLabel('Find a person').fill('carol');
    await page.getByRole('button', { name: /Carol Demo/ }).click();
    await page.getByLabel('Role', { exact: true }).selectOption('COMMS_LEAD');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(group(page, 'Comms Lead')).toContainText('Carol Demo');

    // Alice hands off to Bob and stays a Responder.
    await page.getByRole('button', { name: 'Hand off command' }).click();
    await page.getByLabel('New Incident Commander').selectOption({ label: 'Bob Demo' });
    await page.getByRole('button', { name: 'Hand off', exact: true }).click();
    await expect(group(page, 'Commander')).toContainText('Bob Demo');
    await expect(page.getByText('Incident Commander:').locator('xpath=..')).toContainText('Bob Demo');
    await expect(group(page, /Responders \(1\)/)).toContainText('Alice Demo');

    // Alice leaves.
    await page.getByRole('button', { name: 'Leave' }).click();
    await expect(page.getByRole('region', { name: 'People' })).not.toContainText('Alice Demo');

    // The timeline lists the changes in order.
    await page.reload();
    const entries = page.getByRole('region', { name: 'Timeline' }).getByRole('listitem');
    await expect(entries).toHaveCount(5);
    await expect(entries.nth(1)).toContainText('Bob Demo joined as Responder');
    await expect(entries.nth(2)).toContainText('Carol Demo was added as Comms Lead');
    await expect(entries.nth(3)).toContainText('Incident Commander changed from Alice Demo to Bob Demo');
    await expect(entries.nth(4)).toContainText('Alice Demo left the incident');
  });

  test('TC-2.6-02 an Admin who is not on the incident reassigns command to themself', async ({
    browser,
    page,
  }) => {
    const admin = await apiLogin(browser, ADMIN_EMAIL, ADMIN_PASSWORD);
    const service = await createService(admin);
    const bobApi = await apiLogin(browser, BOB, DEMO_PASSWORD);
    const incident = await declareViaApi(bobApi, [service.id], 'E2E reassign');

    await uiLogin(page, ADMIN_EMAIL, ADMIN_PASSWORD);
    await page.goto(`/incidents/${incident.number}`);
    await page.getByRole('button', { name: 'Reassign Commander' }).click();
    await page.getByLabel('New Incident Commander').fill(ADMIN_EMAIL.split('@')[0]!);
    await page.getByRole('button', { name: new RegExp(ADMIN_EMAIL) }).click();
    await page.getByRole('button', { name: 'Reassign', exact: true }).click();

    await expect(group(page, 'Commander')).toContainText('Admin');
    await page.reload();
    const entries = page.getByRole('region', { name: 'Timeline' }).getByRole('listitem');
    await expect(entries).toHaveCount(3);
    await expect(entries.nth(1)).toContainText('was added as Incident Commander');
    await expect(entries.nth(2)).toContainText('Incident Commander changed from Bob Demo');
  });

  test('TC-2.6-03 a closed incident shows the People panel read-only', async ({ browser, page }) => {
    const admin = await apiLogin(browser, ADMIN_EMAIL, ADMIN_PASSWORD);
    const service = await createService(admin);
    const aliceApi = await apiLogin(browser, ALICE, DEMO_PASSWORD);
    const incident = await declareViaApi(aliceApi, [service.id], 'E2E closed people');
    for (const status of ['IDENTIFIED', 'MONITORING', 'RESOLVED', 'CLOSED']) {
      const res = await aliceApi.post(`/api/v1/incidents/${incident.id}/status`, { data: { status } });
      expect(res.status(), `status ${status}`).toBe(200);
    }

    await uiLogin(page, ALICE, DEMO_PASSWORD);
    await page.goto(`/incidents/${incident.number}`);
    const people = page.getByRole('region', { name: 'People' });
    await expect(people).toContainText('Alice Demo');
    await expect(people.getByRole('button')).toHaveCount(0);
  });

  test('TC-2.6-04 an Admin cannot deactivate a user who is Incident Commander', async ({ browser, page }) => {
    const admin = await apiLogin(browser, ADMIN_EMAIL, ADMIN_PASSWORD);
    const service = await createService(admin);
    const bobApi = await apiLogin(browser, BOB, DEMO_PASSWORD);
    const incident = await declareViaApi(bobApi, [service.id], 'E2E commander cannot be deactivated');

    await uiLogin(page, ADMIN_EMAIL, ADMIN_PASSWORD);
    await page.getByRole('link', { name: 'Users' }).click();
    await page.getByLabel('Search users').fill(BOB);
    const row = page.getByRole('row').filter({ hasText: BOB });
    await row.getByRole('button', { name: 'Deactivate' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Deactivate', exact: true }).click();

    // The message names the incident by its number (auth renders it as plain text, not a link).
    await expect(page.getByRole('alert').filter({ hasText: 'Incident Commander of' })).toContainText(
      incident.number,
    );
  });
});
