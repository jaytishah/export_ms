import { expect, test } from '@playwright/test';
import { signIn, signInAsSales } from './helpers';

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

test('phone header hides on scroll down and returns on scroll up or focus', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAsSales(page);
  const header = page.locator('header').first();
  const bottom = async () => { const b = await header.boundingBox(); return b ? b.y + b.height : NaN; };
  await page.evaluate(() => window.scrollTo(0, 700));
  await expect.poll(bottom).toBeLessThanOrEqual(0);
  await page.evaluate(() => window.scrollTo(0, 600));
  await expect.poll(async () => (await header.boundingBox())?.y).toBe(0);
  await page.evaluate(() => window.scrollTo(0, 900));
  await expect.poll(bottom).toBeLessThanOrEqual(0);
  // Keyboard users tabbing in from the top (skip link, then the logo) bring it back.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect.poll(async () => (await header.boundingBox())?.y).toBe(0);
});

test('progress bar stays hidden on a page that polls', async ({ page }) => {
  await signIn(page);
  await page.goto('/admin/jobs');
  await page.waitForTimeout(1500);
  const bar = page.getByTestId('top-progress');
  await expect(bar).toHaveCount(1);
  let seen = false;
  for (let i = 0; i < 30; i++) { if (await bar.isVisible()) seen = true; await page.waitForTimeout(200); }
  expect(seen).toBe(false);
});

test('notifications fit on a phone and close on Escape or a tap outside', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAsSales(page);
  const bell = page.getByRole('button', { name: /^Notifications/ });
  const panel = page.getByRole('region', { name: 'Notifications' });
  await bell.click();
  await expect(panel).toBeVisible();
  const box = (await panel.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(bell).toBeFocused();
  await bell.click();
  await expect(panel).toBeVisible();
  // Radix starts listening for outside taps a tick after opening; wait out the open animation as a person would.
  await panel.evaluate((el) => Promise.all(el.closest('[role=dialog]')!.getAnimations().map((a) => a.finished)));
  await page.mouse.click(195, 700);
  await expect(panel).toBeHidden();
});
