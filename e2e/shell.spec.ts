import { expect, test } from '@playwright/test';
import { signInAsSales } from './helpers';

test.describe('top header', () => {
  test.beforeEach(async ({ page }) => { await signInAsSales(page); });

  test('tabs lead to the first page the role may open', async ({ page }) => {
    const main = page.getByRole('navigation', { name: 'Main' });
    for (const name of ['Home', 'Sales', 'Orders & stock', 'Shipping', 'Money']) {
      await expect(main.getByRole('link', { name, exact: true })).toBeVisible();
    }
    await main.getByRole('link', { name: 'Sales', exact: true }).click();
    await expect(page).toHaveURL(/\/sales\/enquiries$/);
    const section = page.getByRole('navigation', { name: 'Section' });
    await expect(section.getByRole('link', { name: 'Enquiries' })).toHaveAttribute('aria-current', 'page');

    await main.getByRole('link', { name: 'Orders & stock', exact: true }).click();
    await expect(page).toHaveURL(/\/sales\/orders$/);
    await expect(section.getByRole('link', { name: 'Sales orders' })).toHaveAttribute('aria-current', 'page');
    await expect(section.getByRole('link', { name: 'Purchasing' })).toHaveCount(0);
  });

  test('⚙ menu works from the keyboard', async ({ page }) => {
    const gear = page.getByRole('button', { name: 'Admin and settings' });
    await gear.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Audit log' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('link', { name: 'Settings' })).toBeHidden();
    await expect(gear).toBeFocused();
  });

  test('account menu shows who is signed in and a sign-out button', async ({ page }) => {
    await page.getByRole('button', { name: 'Demo Sales Exec' }).click();
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  });

  test('Home has no sub-tab row', async ({ page }) => {
    await expect(page.getByRole('navigation', { name: 'Section' })).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
  });
});
