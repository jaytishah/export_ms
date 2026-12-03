import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { signIn, openTab } from './helpers';

// Runs after stage-2 (alphabetical order, one worker), which leaves a confirmed sales order to buy against.
test('raises a back-to-back purchase order from a sales order, approves and sends it', async ({ page }, testInfo) => {
  await signIn(page);

  await test.step('Start from the newest sales order', async () => {
    await openTab(page, 'Orders & stock', 'Sales orders');
    await page.getByRole('row').nth(1).getByRole('link').first().click();
    await page.getByRole('link', { name: 'Raise purchase order' }).click();
    await expect(page.getByRole('heading', { name: 'New purchase order' })).toBeVisible();
    await expect(page.getByLabel('Quantity')).toHaveValue('1000');
  });

  await test.step('Fill supplier, delivery and rate, then save', async () => {
    await page.getByLabel('Supplier').selectOption({ label: 'Sample Packaging Supplies' });
    await page.getByLabel('Deliver to').selectOption({ label: 'Morbi plant' });
    await page.getByLabel('Delivery by').fill(new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10));
    await page.getByLabel('Rate (INR)').fill('380.50');
    await expect(page.getByText('Total INR 4,48,990.00')).toBeVisible();
    await page.getByRole('button', { name: 'Save purchase order' }).click();
    await expect(page.getByRole('heading', { name: /^PO\// })).toBeVisible();
    await expect(page.getByText('Draft', { exact: true })).toBeVisible();
  });

  await test.step('Approve, send and download the PDF', async () => {
    await page.getByRole('button', { name: 'Approve' }).click();
    await page.getByRole('button', { name: 'Mark sent to supplier' }).click();
    await expect(page.getByText('Sent to supplier', { exact: true })).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download PDF' }).click()]);
    const file = testInfo.outputPath('purchase-order.pdf');
    await download.saveAs(file);
    expect((await readFile(file)).subarray(0, 5).toString()).toBe('%PDF-');
  });

  await test.step('Receive the goods with a small rejection and see the stock', async () => {
    const batch = `LOT-${Date.now()}`;
    await page.getByLabel('Supplier challan no.').fill('DC-1001');
    await page.getByLabel('Accepted').fill('990');
    await page.getByLabel('Reject reason').fill('Chipped edges');
    await page.getByLabel('Batch / lot').fill(batch);
    await page.getByRole('button', { name: 'Record goods receipt' }).click();
    await expect(page.getByText(/accepted 990, rejected 10 \(Chipped edges\)/)).toBeVisible();
    await expect(page.getByText('Closed', { exact: true })).toBeVisible();
    await page.getByRole('navigation', { name: 'Section' }).getByRole('link', { name: 'Stock', exact: true }).click();
    await expect(page.getByRole('row').filter({ hasText: batch })).toContainText('990 BOX');
    const row = page.getByRole('row').filter({ hasText: batch });
    await row.getByRole('button', { name: /^Adjust/ }).click();
    await page.getByLabel(/^Change/).fill('-2');
    await page.getByLabel('Reason').fill('Two boxes damaged in handling');
    await page.getByRole('button', { name: 'Record adjustment' }).click();
    await expect(row).toContainText('988 BOX');
    await row.getByRole('button', { name: /^History/ }).click();
    await expect(page.getByRole('dialog')).toContainText('Two boxes damaged in handling');
    await expect(page.getByRole('dialog')).toContainText('Goods receipt');
    await page.keyboard.press('Escape');
    await page.goBack();
  });

  await test.step('See it against the sales order', async () => {
    const number = await page.getByRole('heading', { name: /^PO\// }).textContent();
    await page.getByRole('link', { name: /^SO\// }).click();
    await expect(page.getByRole('link', { name: number! })).toBeVisible();
  });
});
