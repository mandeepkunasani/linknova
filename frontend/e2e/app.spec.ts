import { expect, test, type Page } from '@playwright/test';

const API = process.env.E2E_API_URL ?? 'http://localhost:4000';

async function login(page: Page, email = 'business@linknova.dev', password = 'Demo@12345') {
  await page.goto('/login');
  await page.getByPlaceholder('you@company.com').fill(email);
  await page.locator('input[type=password]').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(/\/app$/);
}

test('landing page renders and links to signup', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Every link');
  await page.getByRole('link', { name: /Start free/ }).click();
  await expect(page).toHaveURL(/\/signup/);
});

test('protected routes redirect guests to login', async ({ page }) => {
  await page.goto('/app/links');
  await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Flinks/);
});

test('log in, create a custom link, follow it, and see it in the list', async ({ page, request }) => {
  await login(page);
  await expect(page.getByText('Total clicks')).toBeVisible();
  const alias = `e2e-${Date.now().toString(36)}`;
  await page.locator('aside').getByRole('link', { name: 'Create Short Link' }).click();
  await page.getByPlaceholder(/example\.com\/products/).fill('https://example.com/e2e');
  await page.getByPlaceholder('my-product').fill(alias);
  await expect(page.getByText('Available')).toBeVisible();
  await page.getByRole('button', { name: 'Create link' }).click();
  await expect(page.getByText('Link ready')).toBeVisible();

  const res = await request.get(`${API}/${alias}`, { maxRedirects: 0 });
  expect(res.status()).toBe(302);
  expect(res.headers()['location']).toBe('https://example.com/e2e');

  await page.locator('aside').getByRole('link', { name: 'All Links' }).click();
  await page.getByPlaceholder(/Search by title/).fill(alias);
  await expect(page.getByRole('link', { name: new RegExp(alias) })).toBeVisible();
});

test('analytics dashboard shows charts and breakdowns', async ({ page }) => {
  await login(page);
  await page.getByRole('link', { name: 'Analytics', exact: true }).click();
  await expect(page.getByText('Est. unique visitors').first()).toBeVisible();
  await expect(page.getByText('Locations')).toBeVisible();
  await expect(page.locator('.recharts-surface').first()).toBeVisible();
});

test('QR designer previews and saves a QR code', async ({ page }) => {
  await login(page);
  await page.getByRole('link', { name: 'QR Codes' }).click();
  await page.getByRole('button', { name: 'New QR code' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('select').first().selectOption({ index: 1 });
  await dialog.getByPlaceholder('Poster QR').fill('E2E QR');
  await expect(dialog.getByAltText('QR preview')).toBeVisible();
  await dialog.getByRole('button', { name: 'Save QR code' }).click();
  await expect(page.getByText('E2E QR').first()).toBeVisible();
});

test('free users see upgrade prompts and admins reach the admin panel', async ({ page }) => {
  await login(page, 'free@linknova.dev');
  await page.getByRole('link', { name: 'Campaigns' }).click();
  await expect(page.getByText(/Campaign management is available on Pro/)).toBeVisible();
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/app$/); // non-admins are bounced

  await page.context().clearCookies();
  await login(page, 'admin@linknova.dev', 'Admin@12345');
  await page.goto('/admin/links');
  await expect(page.getByRole('heading', { name: 'Link moderation' })).toBeVisible();
});
