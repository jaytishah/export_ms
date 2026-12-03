import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { signIn, openTab } from './helpers';

// Covers workspace features the trade-flow specs don't: imports with rollback, archive and restore,
// saved views, CSV export, settings, notifications and the phone menu.

test('imports a buyer from CSV, then rolls the import back', async ({ page }, testInfo) => {
  await signIn(page);
  const name = `Imported Buyer ${Date.now()}`;
  const file = testInfo.outputPath('buyers.csv');
  await (await import('node:fs/promises')).writeFile(file, `Legal name,Country,City\n${name},AE,Sharjah\n`);

  await page.goto('/imports');
  await page.getByLabel('What are you importing?').selectOption({ label: 'Buyers' });
  await page.getByLabel('File').setInputFiles(file);
  await page.getByRole('button', { name: 'Upload and map columns' }).click();
  await page.getByRole('button', { name: 'Check rows' }).click();
  await page.getByRole('button', { name: 'Import 1 rows' }).click();
  await expect(page.getByRole('button', { name: 'Roll back this import' })).toBeVisible({ timeout: 20_000 });
  const importUrl = page.url();

  await page.goto('/masters/buyer');
  await page.getByLabel('Search Buyers').fill(name);
  await expect(page.getByRole('link', { name })).toBeVisible();

  await page.goto(importUrl);
  await page.getByRole('button', { name: 'Roll back this import' }).click();
  await expect(page.getByText(/reverted 1/)).toBeVisible({ timeout: 20_000 });
  await page.goto('/masters/buyer');
  await page.getByLabel('Search Buyers').fill(name);
  await expect(page.getByText(/No buyers match/)).toBeVisible();
});

test('archives and restores a record, saves a view and exports CSV', async ({ page }, testInfo) => {
  await signIn(page);
  await page.goto('/masters/location/new');
  const name = `Archive test godown ${Date.now()}`;
  await page.getByRole('combobox', { name: 'Legal entity' }).fill('Demo');
  await page.getByRole('option', { name: /Demo Ceramica Exports/ }).click();
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Type').selectOption('warehouse');
  await page.getByRole('button', { name: 'Create location' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();

  await page.getByRole('button', { name: 'Archive' }).click();
  await page.getByLabel('Reason').fill('Lease ended');
  await page.getByRole('dialog').getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByText('Archived', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText('Active', { exact: true })).toBeVisible();

  await page.goto('/masters/location');
  await page.getByLabel('Search Locations').fill('Archive test godown');
  await page.getByRole('button', { name: 'Save view' }).click();
  const view = `Godowns ${Date.now()}`;
  await page.getByLabel('View name').fill(view);
  await page.getByRole('dialog').getByRole('button', { name: /Save/ }).click();
  await page.getByLabel('Search Locations').fill('');
  await page.getByLabel('Saved views').selectOption({ label: view });
  await expect(page.getByLabel('Search Locations')).toHaveValue('Archive test godown');

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'CSV' }).click()]);
  const csv = testInfo.outputPath('locations.csv');
  await download.saveAs(csv);
  const [header, ...rows] = (await readFile(csv, 'utf8')).trim().split('\n');
  expect(header).toBe('Legal entity,Name,Type,Address,State code');
  expect(rows.some((row) => row.includes('Archive test godown'))).toBe(true);
});

test('saves approval settings, opens notifications and uses the phone menu', async ({ page }) => {
  await signIn(page);
  await page.goto('/settings');
  await page.getByLabel('Quotation margin floor (%)').fill('7.5');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await page.reload();
  await expect(page.getByLabel('Quotation margin floor (%)')).toHaveValue('7.5');
  await page.getByLabel('Quotation margin floor (%)').fill('');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await page.reload();
  await expect(page.getByLabel('Quotation margin floor (%)')).toHaveValue('');

  await page.getByRole('button', { name: /^Notifications/ }).click();
  await expect(page.getByRole('region', { name: 'Notifications' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region', { name: 'Notifications' })).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  // Phones: the tab rows scroll sideways inside the header.
  await openTab(page, 'Orders & stock', 'Purchasing');
  await expect(page.getByRole('heading', { name: 'Purchase orders' })).toBeVisible();
});
