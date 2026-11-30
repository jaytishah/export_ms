import { expect, test } from '@playwright/test';
import { signIn } from './helpers';

test('records a Dubai buyer enquiry for 1,000 boxes of tiles', async ({ page }) => {
  await signIn(page);

  // Entering a near-duplicate of an existing buyer warns before anything is saved.
  await page.goto('/masters/buyer/new');
  await page.getByLabel('Legal name').fill('Gulf Demo Building Material LLC');
  await page.getByRole('combobox', { name: 'Country' }).fill('United Arab');
  await page.getByRole('option', { name: /United Arab Emirates/ }).click();
  const warning = page.getByRole('status').filter({ hasText: 'Possible duplicate buyer' });
  await expect(warning.getByRole('link', { name: 'Gulf Demo Building Materials LLC' })).toBeVisible();
  await page.goto('/');
  await page.getByRole('link', { name: 'Enquiries', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Enquiries', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'New enquiry' }).click();
  const title = `Dubai tile enquiry ${Date.now()}`;
  await page.getByLabel('Enquiry title').fill(title);
  await page.getByRole('combobox', { name: 'Buyer' }).fill('Gulf Demo');
  await page.getByRole('option', { name: /Gulf Demo Building Materials/ }).click();
  await page.getByRole('combobox', { name: 'Product 1' }).fill('TILE-PGVT-6060');
  await page.getByRole('option', { name: /TILE-PGVT-6060/ }).click();
  await page.getByLabel('Quantity (BOX)').fill('1000');
  await page.getByLabel('Buyer notes').fill('Please quote for delivery to Jebel Ali.');
  await page.getByRole('button', { name: 'Save enquiry' }).click();

  await page.getByLabel('Search enquiries').fill(title);
  const row = page.getByRole('row').filter({ hasText: title });
  await expect(row.getByRole('link', { name: 'Gulf Demo Building Materials LLC' })).toBeVisible();
  await row.getByText(title, { exact: true }).click();
  await expect(row).toContainText('1,000 BOX');
  await expect(row).toContainText('Please quote for delivery to Jebel Ali.');
});
