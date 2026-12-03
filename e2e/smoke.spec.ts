import { expect, test } from '@playwright/test';

// TC-0.7-04: the app loads without console errors.
// A logged-out visitor makes one expected API probe, GET /auth/me, which answers 401 (and the browser logs a
// failed load for it). That probe is ignored; everything else must be clean.
test('the web app loads without console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    if (msg.location().url.includes('/api/v1/auth/me')) return;
    errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible();
  expect(errors).toEqual([]);
});
