import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { signIn } from './helpers';

async function pdf(page: Page, link: string, filename: string): Promise<Buffer> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: link }).click(),
  ]);
  await download.saveAs(filename);
  const bytes = await readFile(filename);
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  return bytes;
}

test('Stage 2 gate: priced Dubai enquiry to issued export documents with a packing revision', async ({ page }, testInfo) => {
  await signIn(page);

  await test.step('Create an enquiry for 1,000 boxes', async () => {
    await page.getByRole('link', { name: 'Enquiries', exact: true }).click();
    await page.getByRole('button', { name: 'New enquiry' }).click();
    const title = `Dubai export workflow ${Date.now()}`;
    await page.getByLabel('Enquiry title').fill(title);
    await page.getByRole('combobox', { name: 'Buyer' }).fill('Gulf Demo');
    await page.getByRole('option', { name: /Gulf Demo Building Materials/ }).click();
    await page.getByRole('combobox', { name: 'Product 1' }).fill('TILE-PGVT-6060');
    await page.getByRole('option', { name: /TILE-PGVT-6060/ }).click();
    await page.getByLabel('Quantity (BOX)').fill('1000');
    await page.getByRole('button', { name: 'Save enquiry' }).click();
    await page.getByLabel('Search enquiries').fill(title);
    await page.getByRole('row').filter({ hasText: title }).getByRole('link', { name: 'Open workflow' }).click();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
  });

  await test.step('Price and accept the quotation, then confirm the order', async () => {
    await page.getByRole('button', { name: 'Create quotation' }).click();
    await page.getByLabel('Exporter').selectOption({ label: 'Demo Ceramica Exports Pvt Ltd' });
    await page.getByRole('combobox', { name: /^Currency/ }).selectOption({ label: 'USD' });
    await page.getByLabel('Incoterm').selectOption({ label: 'CIF' });
    await page.getByLabel('Named place').fill('Jebel Ali');
    await page.getByLabel('Payment terms').fill('30% advance TT, 70% CAD');
    await page.getByLabel('Valid until').fill(new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10));
    await page.getByLabel('Exchange rate (INR per currency unit)').fill('80');
    await page.getByLabel('FX buffer (%)').fill('5');
    await page.getByLabel('Target margin (%)').fill('20');
    await page.getByLabel('Freight (INR)', { exact: false }).fill('10000');
    await page.getByLabel('Insurance (INR)', { exact: false }).fill('2000');
    await page.getByLabel('Unit cost (INR)', { exact: false }).fill('400');
    await page.getByRole('button', { name: 'Save quotation' }).click();
    await expect(page.getByRole('cell', { name: 'USD 6,776.30' })).toBeVisible();
    await page.getByRole('button', { name: 'Approve quotation' }).click();
    await page.getByRole('button', { name: 'Mark sent' }).click();
    await page.getByLabel('Acceptance reference').fill('Buyer email approval');
    await page.getByRole('button', { name: 'Record acceptance' }).click();
    await page.getByRole('button', { name: 'Create pro forma invoice' }).click();
    await page.getByLabel('Buyer PO reference').fill('DUBAI-BOX-1000');
    await page.getByRole('button', { name: 'Confirm sales order' }).click();
  });

  await test.step('Set the order terms that print on export documents', async () => {
    await page.getByRole('button', { name: 'Set terms' }).click();
    await expect(page.getByLabel('Final destination')).toHaveValue('Jebel Ali, United Arab Emirates');
    await page.getByLabel('Port of loading').selectOption({ label: 'Mundra (INMUN1)' });
    await page.getByLabel('Port of discharge').selectOption({ label: 'Jebel Ali (AEJEA)' });
    await page.getByRole('checkbox', { name: 'Governing law and arbitration' }).check();
    await page.getByRole('button', { name: 'Save terms' }).click();
    await pdf(page, 'Download sales contract', testInfo.outputPath('sales-contract.pdf'));
    await expect(page.getByText('Mundra (INMUN1)')).toBeVisible();
    await expect(page.getByText('±5%')).toBeVisible();
  });

  await test.step('Set the payment plan: 30% advance after order, 70% CAD at bill of lading', async () => {
    await page.getByRole('button', { name: 'Set milestones' }).click();
    await page.getByLabel('Share (%)').first().fill('40');
    await page.getByRole('button', { name: 'Save milestones' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'add up to 100%' })).toBeVisible();
    await page.getByLabel('Share (%)').first().fill('30');
    await page.getByRole('button', { name: 'Save milestones' }).click();
    await expect(page.getByText('30% Advance (TT) · 7 days after order')).toBeVisible();
    await expect(page.getByText('USD 2,032.89')).toBeVisible();
    await expect(page.getByText('USD 4,743.41')).toBeVisible();
  });

  await test.step('Download the quotation and pro forma invoice PDFs', async () => {
    await pdf(page, 'Download quotation revision 1', testInfo.outputPath('quotation-revision-1.pdf'));
    await pdf(page, 'Download PI PDF', testInfo.outputPath('proforma-invoice.pdf'));
  });

  await test.step('Open the quotation and pro forma print views', async () => {
    const preview = await page.context().newPage();
    try {
      for (const [link, heading] of [['Print quotation', 'Quotation'], ['Print pro forma invoice', 'Pro forma invoice']]) {
        const href = await page.getByRole('link', { name: link }).getAttribute('href');
        expect(href).toBeTruthy();
        await preview.goto(new URL(href!, page.url()).href);
        await expect(preview.getByRole('heading', { name: heading, exact: true })).toBeVisible();
        await expect(preview.getByRole('button', { name: 'Print or save PDF' })).toBeVisible();
      }
    } finally {
      await preview.close();
    }
  });

  await test.step('Issue the PDFs and keep the original after a reweigh', async () => {
    await page.getByRole('button', { name: 'Save packing' }).click();
    await page.getByRole('button', { name: 'Issue documents' }).click();
    await pdf(page, 'Download commercial invoice revision 1', testInfo.outputPath('commercial-invoice-revision-1.pdf'));
    await pdf(page, 'Download invoice-cum-packing list revision 1', testInfo.outputPath('invoice-cum-packing-list-revision-1.pdf'));
    const original = await pdf(page, 'Download packing list revision 1', testInfo.outputPath('packing-list-revision-1.pdf'));

    await page.getByRole('button', { name: 'Edit packing' }).click();
    await page.getByLabel('Gross weight (kg)').fill('14125');
    await page.getByLabel('Change reason').fill('Warehouse reweigh');
    await page.getByLabel('Shipping marks').fill('GULF DEMO / JEBEL ALI / MADE IN INDIA');
    await page.getByRole('button', { name: 'Save packing' }).click();
    await expect(page.getByText('Out of sync', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: /Gross weight \(kg\):\s*14,000\s*→\s*14,125/ })).toBeVisible();
    await page.getByRole('button', { name: 'Reissue documents' }).click();
    const revised = await pdf(page, 'Download packing list revision 2', testInfo.outputPath('packing-list-revision-2.pdf'));
    expect(revised).not.toEqual(original);
    const archived = await pdf(page, 'Download packing list revision 1', testInfo.outputPath('packing-list-revision-1-again.pdf'));
    expect(archived).toEqual(original);
  });

  await test.step('Amend the order: revised price, re-approval, buyer acceptance, reissued invoice', async () => {
    await page.getByRole('button', { name: 'Amend order' }).click();
    await page.getByLabel('Amendment reason').fill('Buyer agreed a higher price for faster dispatch');
    await page.getByLabel('Target margin (%)').fill('25');
    await page.getByRole('button', { name: 'Save quotation' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Order amendment in progress' })).toBeVisible();
    await page.getByRole('button', { name: 'Approve quotation' }).click();
    await page.getByRole('button', { name: 'Mark sent' }).click();
    await page.getByLabel('Acceptance reference').fill('Buyer email, revised price');
    await page.getByRole('button', { name: 'Record acceptance' }).click();
    await expect(page.getByText('The order was amended since issuance')).toBeVisible();
    await page.getByRole('button', { name: 'Reissue documents' }).click();
    await pdf(page, 'Download commercial invoice revision 3', testInfo.outputPath('commercial-invoice-revision-3-amended.pdf'));
  });

  await test.step('Find the order in the Sales orders register', async () => {
    await page.getByRole('link', { name: 'Sales orders' }).click();
    await page.getByLabel('Search sales orders').fill('DUBAI-BOX-1000');
    const newest = page.getByRole('row').nth(1);
    await expect(newest).toContainText('PO DUBAI-BOX-1000');
    await expect(newest).toContainText('Issued');
    await expect(newest).not.toContainText('Terms missing');
  });

  await test.step('See the order on the buyer 360 Trade tab', async () => {
    await page.getByRole('row').nth(1).getByRole('cell').nth(1).getByText('Gulf Demo Building Materials LLC').waitFor();
    await page.getByRole('link', { name: 'Buyers' }).click();
    await page.getByLabel('Search Buyers').fill('Gulf Demo');
    await page.getByRole('link', { name: 'Gulf Demo Building Materials LLC' }).first().click();
    await page.getByRole('tab', { name: 'Trade' }).click();
    await expect(page.getByText('Open quotations')).toBeVisible();
    await page.getByLabel("Search this buyer's orders").fill('DUBAI-BOX-1000');
    await expect(page.getByRole('row').filter({ hasText: 'PO DUBAI-BOX-1000' }).first()).toBeVisible();
  });

  await test.step('Find the issued documents in the document vault', async () => {
    await page.getByRole('link', { name: 'Document vault' }).click();
    const newest = page.getByRole('row').nth(1);
    await expect(newest).toContainText('Commercial invoice · revision 3');
    await expect(newest).toContainText('Current');
    await expect(page.getByRole('row').filter({ hasText: 'Commercial invoice · revision 1' }).first()).toContainText('Superseded');
  });
});
