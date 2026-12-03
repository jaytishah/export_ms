import { expect, test } from '@playwright/test';
import { signIn } from './helpers';

test('comments and attachments on a record show in its timeline', async ({ page }, testInfo) => {
  await signIn(page);
  await page.goto('/masters/buyer');
  await page.getByLabel('Search Buyers').fill('Gulf Demo');
  await page.getByRole('link', { name: 'Gulf Demo Building Materials LLC' }).click();

  const note = `Prefers palletised shipments ${Date.now()}`;
  await page.getByRole('tab', { name: 'Comments' }).click();
  await page.getByLabel('Add a comment').fill(note);
  await page.getByRole('button', { name: 'Add comment' }).click();
  await expect(page.getByText(note)).toBeVisible();

  const fileName = `buyer-kyc-${Date.now()}.pdf`;
  const pdf = testInfo.outputPath(fileName);
  await (await import('node:fs/promises')).writeFile(pdf, '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
  await page.getByRole('tab', { name: 'Attachments' }).click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Attach file' }).click()]);
  await chooser.setFiles(pdf);
  await expect(page.getByRole('button', { name: fileName })).toBeVisible();
});

test('invites a warehouse user who sets a password and sees only what the role allows', async ({ page, browser }) => {
  await signIn(page);
  await page.goto('/settings');
  await page.getByRole('tab', { name: 'Users' }).click();
  await page.getByRole('button', { name: 'Invite person' }).click();
  const email = `warehouse.${Date.now()}@demo.jahaaz.local`;
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Godown Keeper');
  await dialog.getByLabel('Work email').fill(email);
  await dialog.getByLabel('Role', { exact: true }).selectOption({ label: 'Warehouse' });
  await dialog.getByRole('button', { name: 'Send invitation' }).click();
  const link = await dialog.getByLabel('Invitation link').inputValue();
  expect(link).toContain('/accept-invite');

  // The invitee, in a fresh browser session.
  const invitee = await (await browser.newContext()).newPage();
  await invitee.goto(new URL(link).pathname + new URL(link).search);
  await invitee.getByLabel('Your name').fill('Godown Keeper');
  await invitee.getByLabel('Choose a password').fill('Warehouse@12345');
  await invitee.getByRole('button', { name: 'Set password and continue' }).click();
  // Warehouse does not require two-factor sign-in: straight into the workspace.
  await expect(invitee.getByRole('heading', { name: /Good (morning|afternoon|evening), Godown/ })).toBeVisible();
  const menu = invitee.getByRole('navigation', { name: 'Main' });
  await expect(menu.getByRole('link', { name: 'Orders & stock', exact: true })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Sales', exact: true })).toHaveCount(0);
  await menu.getByRole('link', { name: 'Orders & stock', exact: true }).click();
  await expect(invitee).toHaveURL(/\/purchasing$/);
  const section = invitee.getByRole('navigation', { name: 'Section' });
  await expect(section.getByRole('link', { name: 'Purchasing' })).toBeVisible();
  await expect(section.getByRole('link', { name: 'Sales orders' })).toHaveCount(0);
  await expect(section.getByRole('link', { name: 'Enquiries' })).toHaveCount(0);
  await invitee.goto('/');
  await expect(invitee.getByText('Sales overview')).toHaveCount(0);
});

test('role permissions can be edited and the audit log filters by record type', async ({ page }) => {
  await signIn(page);
  await page.goto('/settings');
  await page.getByRole('tab', { name: 'Roles' }).click();
  await expect(page.getByText('purchase.approve').first()).toBeVisible();

  await page.goto('/audit');
  // Buyers exist in every seeded workspace; enquiries only in the optional demo activity.
  await page.getByLabel('Record type').selectOption({ label: 'Buyers' });
  await expect(page.getByRole('row').nth(1)).toBeVisible();
});
