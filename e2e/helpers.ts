import { expect, type Page } from '@playwright/test';
import { authenticator } from 'otplib';

// Demo seed credentials (fictitious and local). See apps/api/src/seed/seed.ts.
const OWNER = { email: 'owner@demo.jahaaz.local', password: 'Demo@12345!', totp: 'JBSWY3DPEHPK3PXP' };

export async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Work email').fill(OWNER.email);
  await page.getByLabel('Password').fill(OWNER.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Two-factor sign-in' })).toBeVisible();
  await page.getByLabel('Six-digit code from your app').fill(authenticator.generate(OWNER.totp));
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening)/ })).toBeVisible();
}

/** The demo sales executive: no second factor, sales permissions only. */
export async function signInAsSales(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Work email').fill('sales@demo.jahaaz.local');
  await page.getByLabel('Password').fill(OWNER.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening)/ })).toBeVisible();
}

/** Navigate the top header: a tab, then optionally one of its sub-tabs. */
export async function openTab(page: Page, tab: string, sub?: string) {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: tab, exact: true }).click();
  if (sub) await page.getByRole('navigation', { name: 'Section' }).getByRole('link', { name: sub, exact: true }).click();
}
