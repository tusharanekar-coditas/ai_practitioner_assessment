import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

/**
 * Auth journeys (modules/auth/testcases.md TC-2.6-01 to TC-2.6-06). They run against the full stack
 * (`docker compose up` + `npm run db:seed`), using the seeded Admin from `.env`.
 */
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.test';
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD ?? 'change-me-admin';
const BASE_URL = process.env.E2E_BASE_URL ?? 'http://localhost:5173';

const TEMP_PASSWORD = 'Temp-pass-123';
const FINAL_PASSWORD = 'Final-pass-123';

async function uiLogin(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
}

/** Clicks "Log in" and waits for the login request to finish. */
async function submitAndWaitForLogin(page: Page) {
  await Promise.all([
    page.waitForResponse((res) => res.url().includes('/api/v1/auth/login')),
    page.getByRole('button', { name: 'Log in' }).click(),
  ]);
}

async function uiLogout(page: Page) {
  await page.getByRole('button', { name: /User menu for/ }).click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
}

/** An API client with its own session cookie (the web dev server proxies /api to the API). */
async function apiLogin(browser: Browser, email: string, password: string): Promise<APIRequestContext> {
  const context = await browser.newContext({ baseURL: BASE_URL });
  const res = await context.request.post('/api/v1/auth/login', { data: { email, password } });
  expect(res.status(), `API login as ${email}`).toBe(200);
  return context.request;
}

/** Creates an active Member who already chose their own password (no forced change). */
async function createActiveMember(browser: Browser, admin: APIRequestContext) {
  const email = `e2e-${randomUUID().slice(0, 8)}@example.test`;
  const created = await admin.post('/api/v1/users', {
    data: { email, name: 'E2E Member', appRole: 'MEMBER', temporaryPassword: TEMP_PASSWORD },
  });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };

  const memberApi = await apiLogin(browser, email, TEMP_PASSWORD);
  const changed = await memberApi.post('/api/v1/auth/change-password', {
    data: { currentPassword: TEMP_PASSWORD, newPassword: FINAL_PASSWORD },
  });
  expect(changed.status()).toBe(204);
  return { id, email, password: FINAL_PASSWORD };
}

test('TC-2.6-01 Admin creates a user, the user logs in with the temporary password, changes it and reaches home', async ({
  page,
}) => {
  const email = `e2e-${randomUUID().slice(0, 8)}@example.test`;

  await uiLogin(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  await expect(page.getByRole('heading', { name: 'Incident Management' })).toBeVisible();

  await page.getByRole('link', { name: 'Users' }).click();
  await expect(page.getByRole('heading', { name: 'Users' })).toBeVisible();
  await page.getByRole('button', { name: 'New user' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Email').fill(email);
  await dialog.getByLabel('Name').fill('Journey User');
  await dialog.getByLabel('Temporary password').fill(TEMP_PASSWORD);
  await dialog.getByRole('button', { name: 'Create user' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByText(email)).toBeVisible();

  await uiLogout(page);

  // The new user must change the temporary password before anything else.
  await uiLogin(page, email, TEMP_PASSWORD);
  await expect(page).toHaveURL(/\/account\/password$/);
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await page.getByLabel('Current password').fill(TEMP_PASSWORD);
  await page.getByLabel('New password', { exact: true }).fill(FINAL_PASSWORD);
  await page.getByLabel('Confirm new password').fill(FINAL_PASSWORD);
  await page.getByRole('button', { name: 'Change password' }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Incident Management' })).toBeVisible();
  await expect(page.getByRole('button', { name: /User menu for Journey User/ })).toBeVisible();
});

test('TC-2.6-02 a deactivated user is sent to /login on their next request and cannot log back in', async ({
  browser,
}) => {
  const adminApi = await apiLogin(browser, ADMIN_EMAIL, ADMIN_PASSWORD);
  const member = await createActiveMember(browser, adminApi);

  // Browser A: the Member is logged in.
  const memberContext = await browser.newContext({ baseURL: BASE_URL });
  const memberPage = await memberContext.newPage();
  await uiLogin(memberPage, member.email, member.password);
  await expect(memberPage.getByRole('button', { name: /User menu for E2E Member/ })).toBeVisible();

  // Browser B: the Admin deactivates them.
  const deactivated = await adminApi.post(`/api/v1/users/${member.id}/deactivate`);
  expect(deactivated.status()).toBe(200);

  // The Member's next request (a reload loads /auth/me) is a 401: they land on the login page.
  await memberPage.reload();
  await expect(memberPage).toHaveURL(/\/login/);

  await uiLogin(memberPage, member.email, member.password);
  await expect(memberPage.getByRole('alert')).toHaveText('Invalid email or password.');
  await memberContext.close();
});

test('TC-2.6-03 a logged-out visit to /admin/users goes to login and back to /admin/users', async ({
  page,
}) => {
  await page.goto('/admin/users');
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin%2Fusers$/);

  await page.getByLabel('Email').fill(ADMIN_EMAIL);
  await page.getByLabel('Password').fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();

  await expect(page).toHaveURL(/\/admin\/users$/);
  await expect(page.getByRole('heading', { name: 'Users' })).toBeVisible();
});

test('TC-2.6-04 a Member sees no Users link and gets Not allowed on /admin/users', async ({
  browser,
  page,
}) => {
  const adminApi = await apiLogin(browser, ADMIN_EMAIL, ADMIN_PASSWORD);
  const member = await createActiveMember(browser, adminApi);

  await uiLogin(page, member.email, member.password);
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Users' })).toHaveCount(0);

  await page.goto('/admin/users');
  await expect(page.getByRole('heading', { name: 'Not allowed' })).toBeVisible();
});

test('TC-2.6-05 five wrong passwords show the lock message with the minutes left', async ({ page }) => {
  // An email with no account is throttled the same way, so the seeded accounts stay usable for other tests.
  const email = `lockout-${randomUUID().slice(0, 8)}@example.test`;
  await page.goto('/login');
  for (let attempt = 1; attempt <= 5; attempt++) {
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(`wrong-password-${attempt}`);
    await submitAndWaitForLogin(page);
    await expect(page.getByRole('alert')).toHaveText('Invalid email or password.');
  }
  await page.getByLabel('Password').fill('wrong-password-6');
  await submitAndWaitForLogin(page);
  await expect(page.getByRole('alert')).toHaveText(/Too many attempts\. Try again in \d+ minutes?\./);
});

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 768, height: 1024 },
]) {
  test(`TC-2.6-06 login and users pages fit a ${viewport.width}px wide window`, async ({ page }) => {
    await page.setViewportSize(viewport);

    const noHorizontalScroll = () =>
      page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

    await page.goto('/login');
    await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();
    expect(await noHorizontalScroll()).toBe(true);

    await uiLogin(page, ADMIN_EMAIL, ADMIN_PASSWORD);
    await page.getByRole('link', { name: 'Users' }).click();
    await expect(page.getByRole('button', { name: 'New user' })).toBeVisible();
    await expect(page.getByLabel('Search users')).toBeVisible();
    await expect(page.getByLabel('Status')).toBeVisible();
    await expect(page.getByLabel('Role')).toBeVisible();
    await expect(page.getByRole('button', { name: /User menu for/ })).toBeVisible();
    expect(await noHorizontalScroll()).toBe(true);
  });
}
