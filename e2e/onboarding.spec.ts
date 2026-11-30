import { expect, test } from '@playwright/test';
import { authenticator } from 'otplib';

// A brand-new exporter: sign up, enrol two-factor, save recovery codes, then find their way in an empty workspace.
test('a new exporter signs up, enrols two-factor and sees helpful empty pages', async ({ page }) => {
  test.setTimeout(120_000);
  const shots = process.env.SHOTS;
  const snap = async (name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };
  const stamp = Date.now();

  await page.goto('/signup');
  await page.getByLabel('Company name').fill(`Fresh Exports ${stamp}`);
  await page.getByLabel('Your name').fill('Asha Mehta');
  await page.getByLabel('Work email').fill(`asha.${stamp}@fresh-exports.example`);
  await page.getByLabel('Password').fill('Fresh-Exports-2026!');
  await page.getByRole('button', { name: 'Create workspace' }).click();

  const secret = (await page.locator('code').first().textContent())!.trim();
  await page.getByLabel('Six-digit code from your app').fill(authenticator.generate(secret));
  await page.getByRole('button', { name: 'Confirm and continue' }).click();
  await expect(page.getByRole('heading', { name: 'Save your recovery codes' })).toBeVisible();
  await page.getByRole('button', { name: 'I have saved them' }).click();

  await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Asha/ })).toBeVisible();
  // Setup is incomplete, so the checklist leads the way.
  await expect(page.getByRole('heading', { name: /^Setup/ })).toBeVisible();
  await snap('empty-home');

  // Each empty page names what to do next, not just that it is empty.
  for (const [path, heading, name, empty, next] of [
    ['/sales/enquiries', 'Enquiries', 'empty-enquiries', 'No enquiries yet', 'buyer'],
    ['/sales/orders', 'Sales orders', 'empty-orders', 'No sales orders yet', 'enquiry'],
    ['/sales/quotations', 'Quotations', 'empty-quotations', 'No quotations yet', 'enquiry'],
    ['/purchasing', 'Purchase orders', 'empty-purchasing', 'No purchase orders yet', 'sales order'],
    ['/inventory', 'Stock on hand', 'empty-stock', 'No stock yet', 'Purchasing'],
    ['/documents', 'Document vault', 'empty-documents', 'No documents issued yet', 'Sales orders'],
    ['/masters/buyer', 'Buyers', 'empty-buyers', 'No buyers yet', 'Add the first buyer'],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await expect(page.getByText(empty, { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: next, exact: true }).first()).toBeVisible();
    await snap(name);
  }
  await page.goto('/sales/pipeline');
  await expect(page.getByRole('region', { name: 'New enquiry' })).toBeVisible();
});
