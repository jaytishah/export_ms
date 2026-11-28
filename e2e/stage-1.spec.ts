import { expect, test, type Page } from '@playwright/test';
import { authenticator } from 'otplib';

// Demo seed credentials (fictitious, local only). See apps/api/src/seed/seed.ts.
const OWNER = { email: 'owner@demo.jahaaz.local', password: 'Demo@12345!', totp: 'JBSWY3DPEHPK3PXP' };
const shot = (page: Page, name: string) => page.screenshot({ path: `e2e/screenshots/${name}.png`, fullPage: true });

async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Work email').fill(OWNER.email);
  await page.getByLabel('Password').fill(OWNER.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Two-factor sign-in' })).toBeVisible();
  await page.getByLabel('Six-digit code from your app').fill(authenticator.generate(OWNER.totp));
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening)/ })).toBeVisible();
}

test('Stage 1 gate: sign in with MFA, create and edit a master, see the audited change', async ({ page }) => {
  await page.goto('/login');
  await shot(page, '01-login');
  await signIn(page);
  // The seeded RCMC expires in ~40 days: the clock engine has put it in warning.
  await expect(page.getByRole('link', { name: /RCMC/ }).first()).toBeVisible();
  await expect(page.getByText('Setup · 6 of 6')).toBeVisible();
  await shot(page, '02-home');

  // Create a buyer through the generated form, including a ref picker.
  const name = `E2E Buyer ${Date.now()}`;
  await page.goto('/masters/buyer');
  await expect(page.getByRole('heading', { name: 'Buyers', exact: true })).toBeVisible();
  await shot(page, '03-buyers');
  await page.getByRole('link', { name: /New buyer/ }).click();
  await page.getByLabel('Legal name').fill(name);
  await page.getByRole('combobox', { name: 'Country' }).click();
  await page.getByRole('combobox', { name: 'Country' }).fill('Oman');
  await page.getByRole('option', { name: /Oman/ }).click();
  await page.getByLabel('City').fill('Muscat');
  await page.getByLabel('Credit limit (buyer currency)').fill('12500.00');
  await shot(page, '04-new-buyer');
  await page.getByRole('button', { name: 'Create buyer' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await shot(page, '05-record');

  // Edit: change the city.
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('City').fill('Sohar');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('button', { name: 'Edit' })).toBeVisible();
  await expect(page.getByText('Sohar').first()).toBeVisible();

  // The timeline shows who changed what, before → after.
  await page.getByRole('tab', { name: 'Timeline' }).click();
  const change = page.locator('li', { hasText: 'Changed' }).first();
  await expect(change).toContainText('Demo Owner');
  await expect(change.locator('del')).toHaveText('Muscat');
  await expect(change.locator('ins')).toHaveText('Sohar');
  await shot(page, '06-timeline');

  // Global search finds the new record.
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Search buyers/).fill(name.split(' ').slice(0, 2).join(' '));
  await expect(page.getByRole('option', { name: new RegExp(name) })).toBeVisible();
  await shot(page, '07-search');
  await page.keyboard.press('Escape');

  // The tenant-wide audit log lists the change.
  await page.goto('/audit');
  await expect(page.getByRole('link', { name }).first()).toBeVisible();
  await shot(page, '08-audit');

  // Settings and imports render.
  await page.goto('/settings');
  await expect(page.getByLabel('Workspace name')).toHaveValue('Demo Ceramica');
  await page.goto('/imports');
  await expect(page.getByRole('heading', { name: 'Imports', exact: true })).toBeVisible();
  await shot(page, '09-imports');
});
