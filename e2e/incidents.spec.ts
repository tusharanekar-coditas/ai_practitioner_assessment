import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

/**
 * Incidents journeys (modules/incidents/testcases.md TC-4.8-01 to TC-4.8-07). They run against the full stack
 * (`docker compose up` + `npm run db:seed`) with the seeded Admin and demo Members from `.env`.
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

/** A fresh catalog service, so journeys do not depend on each other's data. */
async function createService(admin: APIRequestContext, name = `E2E ${randomUUID().slice(0, 8)}`) {
  const res = await admin.post('/api/v1/services', { data: { name, owningTeam: 'E2E' } });
  expect(res.status()).toBe(201);
  return (await res.json()) as { id: string; name: string };
}

async function declareViaApi(
  api: APIRequestContext,
  serviceIds: string[],
  severity = 'SEV3',
  title = 'E2E incident',
) {
  const res = await api.post('/api/v1/incidents', {
    data: { title, severity, summary: 'Created by an end-to-end test', serviceIds },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { id: string; number: string };
}

async function changeStatus(page: Page, label: string) {
  await page.getByLabel('Change status').selectOption({ label });
  await page.getByRole('button', { name: 'Change status' }).click();
}

async function declareThroughUi(
  page: Page,
  title: string,
  severity: 'SEV1' | 'SEV3',
  serviceNames: string[],
) {
  await page.getByRole('link', { name: 'Declare incident' }).first().click();
  await page.getByLabel('Title').fill(title);
  await page.getByRole('radio', { name: new RegExp(severity) }).check();
  await page.getByLabel('Summary and symptoms').fill('Declared by an end-to-end test');
  for (const name of serviceNames) await page.getByRole('checkbox', { name }).check();
  await page.getByRole('button', { name: 'Declare incident' }).click();
  await expect(page).toHaveURL(/\/incidents\/INC-\d+$/);
}

test.describe('incidents', () => {
  test('TC-4.8-01 a Member declares a SEV3 and walks it to Closed', async ({ page, browser }) => {
    const admin = await apiLogin(browser, ADMIN_EMAIL, ADMIN_PASSWORD);
    const [a, b] = [await createService(admin), await createService(admin)];
    await uiLogin(page, ALICE, DEMO_PASSWORD);
    await declareThroughUi(page, 'E2E SEV3 lifecycle', 'SEV3', [a.name, b.name]);

    await changeStatus(page, 'Identified');
    await expect(page.getByText('Status changed from Investigating to Identified')).toBeVisible();
    await changeStatus(page, 'Monitoring');
    await changeStatus(page, 'Resolved');
    await changeStatus(page, 'Closed');
    await page.getByRole('button', { name: 'Close incident' }).click();

    await expect(page.getByText(/Closed, read-only/)).toBeVisible();
    // Declared + 4 status changes.
    await expect(page.getByRole('region', { name: 'Timeline' }).getByRole('listitem')).toHaveCount(5);
  });

  test('TC-4.8-02 closing a SEV1 is refused with the postmortem message', async ({ page, browser }) => {
    const admin = await apiLogin(browser, ADMIN_EMAIL, ADMIN_PASSWORD);
    const svc = await createService(admin);
    await uiLogin(page, ALICE, DEMO_PASSWORD);
    await declareThroughUi(page, 'E2E SEV1 close refused', 'SEV1', [svc.name]);
    for (const status of ['Identified', 'Monitoring', 'Resolved']) await changeStatus(page, status);
    await changeStatus(page, 'Closed');
    await page.getByRole('button', { name: 'Close incident' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'postmortem is published' })).toBeVisible();
    await expect(page.getByText('Resolved').first()).toBeVisible();
  });

  test('TC-4.8-03 declaring from the dashboard takes under 30 seconds', async ({ page, browser }) => {
    const admin = await apiLogin(browser, ADMIN_EMAIL, ADMIN_PASSWORD);
    const svc = await createService(admin);
    await uiLogin(page, ALICE, DEMO_PASSWORD);
    const started = Date.now();
    await declareThroughUi(page, 'E2E timed declare', 'SEV3', [svc.name]);
    expect(Date.now() - started).toBeLessThan(30_000);
  });

  test('TC-4.8-04 an archived service leaves the declare picker but stays on old incidents', async ({
    page,
    browser,
  }) => {
    const admin = await apiLogin(browser, ADMIN_EMAIL, ADMIN_PASSWORD);
    const alice = await apiLogin(browser, ALICE, DEMO_PASSWORD);
    const svc = await createService(admin);
    const incident = await declareViaApi(alice, [svc.id], 'SEV3', 'E2E archived service');

    await uiLogin(page, ADMIN_EMAIL, ADMIN_PASSWORD);
    await page.getByRole('link', { name: 'Services' }).click();
    await page.getByLabel('Search services').fill(svc.name);
    await page.getByRole('button', { name: `Archive ${svc.name}` }).click();
    await expect(page.getByText(`${svc.name} was archived.`)).toBeVisible();

    await page.goto('/incidents/new');
    await expect(page.getByRole('checkbox', { name: svc.name })).toHaveCount(0);
    await page.goto(`/incidents/${incident.number}`);
    await expect(page.getByText('(archived)')).toBeVisible();
  });

  test('TC-4.8-05 list filters survive a reload', async ({ page, browser }) => {
    const admin = await apiLogin(browser, ADMIN_EMAIL, ADMIN_PASSWORD);
    const alice = await apiLogin(browser, ALICE, DEMO_PASSWORD);
    const svc = await createService(admin);
    await declareViaApi(alice, [svc.id], 'SEV1', 'E2E filter me');
    await uiLogin(page, ALICE, DEMO_PASSWORD);
    await page.goto('/incidents');
    await page.getByRole('checkbox', { name: 'SEV1' }).check();
    await page.getByRole('checkbox', { name: 'Investigating' }).check();
    await expect(page).toHaveURL(/status=INVESTIGATING/);
    await page.reload();
    await expect(page.getByRole('checkbox', { name: 'SEV1' })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Investigating' })).toBeChecked();
    for (const badge of await page.getByTestId(/incident-row-/).all()) {
      await expect(badge).toContainText('SEV1');
    }
  });

  test('TC-4.8-06 a Member who is not on the incident can read it but has no controls', async ({
    page,
    browser,
  }) => {
    const admin = await apiLogin(browser, ADMIN_EMAIL, ADMIN_PASSWORD);
    const alice = await apiLogin(browser, ALICE, DEMO_PASSWORD);
    const svc = await createService(admin);
    const incident = await declareViaApi(alice, [svc.id], 'SEV3', 'E2E read only for others');
    await uiLogin(page, BOB, DEMO_PASSWORD);
    await page.goto(`/incidents/${incident.number}`);
    await expect(page.getByRole('heading', { name: 'E2E read only for others' })).toBeVisible();
    await expect(page.getByLabel('Change status')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Change severity' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Edit summary' })).toHaveCount(0);
  });

  for (const size of [
    { width: 1280, height: 800 },
    { width: 768, height: 1024 },
  ]) {
    test(`TC-4.8-07 no horizontal scroll at ${size.width}px`, async ({ page, browser }) => {
      const admin = await apiLogin(browser, ADMIN_EMAIL, ADMIN_PASSWORD);
      const alice = await apiLogin(browser, ALICE, DEMO_PASSWORD);
      const svc = await createService(admin);
      const incident = await declareViaApi(alice, [svc.id], 'SEV3', 'E2E layout');
      await page.setViewportSize(size);
      await uiLogin(page, ALICE, DEMO_PASSWORD);
      for (const path of ['/', '/incidents', '/incidents/new', `/incidents/${incident.number}`]) {
        await page.goto(path);
        await page.waitForLoadState('networkidle');
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(0);
      }
    });
  }
});
