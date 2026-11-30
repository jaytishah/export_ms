import { expect, test } from '@playwright/test';
import { signIn } from './helpers';

test('moves an enquiry through the pipeline, with a next step and a loss reason', async ({ page }) => {
  await signIn(page);
  const title = `Pipeline tiles for Doha ${Date.now()}`;

  await test.step('Create an enquiry and give it a deal value and next step', async () => {
    await page.getByRole('link', { name: 'Enquiries', exact: true }).click();
    await page.getByRole('button', { name: 'New enquiry' }).click();
    await page.getByLabel('Enquiry title').fill(title);
    await page.getByRole('combobox', { name: 'Buyer' }).fill('Gulf Demo');
    await page.getByRole('option', { name: /Gulf Demo Building Materials/ }).click();
    await page.getByRole('combobox', { name: 'Product 1' }).fill('TILE-PGVT-6060');
    await page.getByRole('option', { name: /TILE-PGVT-6060/ }).click();
    await page.getByLabel('Quantity (BOX)').fill('500');
    await page.getByRole('button', { name: 'Save enquiry' }).click();
    await page.getByLabel('Search enquiries').fill(title);
    await page.getByRole('row').filter({ hasText: title }).getByRole('link', { name: 'Open workflow' }).click();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();

    await page.getByRole('button', { name: 'Edit deal' }).click();
    await page.getByLabel('Stage').selectOption({ label: 'Negotiation' });
    await page.getByLabel('Estimated value').fill('5000');
    await page.getByLabel('Estimate currency').selectOption({ label: 'USD' });
    await page.getByLabel('Next step', { exact: true }).fill('Call buyer about freight');
    await page.getByLabel('Next step due').fill(new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10));
    await page.getByRole('button', { name: 'Save deal' }).click();
    await expect(page.getByText('Negotiation · 60%')).toBeVisible();
    await expect(page.getByText('USD 5,000.00 (estimate)')).toBeVisible();
  });

  await test.step('Add a task and see it under My tasks on Home', async () => {
    const task = `Call buyer about shade ${Date.now()}`;
    await page.getByLabel('New task').fill(task);
    await page.getByRole('button', { name: 'Add task' }).click();
    await expect(page.getByRole('checkbox', { name: `Complete task ${task}` })).toBeVisible();
    await page.getByRole('link', { name: 'Home' }).click();
    await expect(page.getByText('Quotes awaiting approval')).toBeVisible();
    const mine = page.getByRole('listitem').filter({ hasText: task });
    await expect(mine.getByRole('link', { name: title })).toBeVisible();
    await mine.getByRole('checkbox').click();
    await expect(page.getByText(task)).toBeHidden();
    await page.goBack();
  });

  await test.step('Send a sample and record the buyer approval', async () => {
    await page.getByRole('button', { name: 'Request sample' }).click();
    await page.getByLabel('Sample quantity').fill('2');
    await page.getByLabel('Purpose').fill('Shade check');
    await page.getByRole('button', { name: 'Save sample' }).click();
    await page.getByRole('button', { name: 'Start production' }).click();
    await page.getByLabel('Courier').fill('DHL');
    await page.getByLabel('AWB number').fill('1234567890');
    await page.getByRole('button', { name: 'Mark dispatched' }).click();
    await page.getByRole('button', { name: 'Mark delivered' }).click();
    await page.getByLabel('Buyer feedback').fill('Shade matches');
    await page.getByRole('button', { name: 'Approved', exact: true }).click();
    await expect(page.getByText('Feedback received: approved')).toBeVisible();
    await expect(page.getByText(/DHL AWB 1234567890/)).toBeVisible();
  });

  await test.step('See it on the board and mark it lost with a reason', async () => {
    await page.getByRole('link', { name: 'Leads & pipeline' }).click();
    const negotiation = page.getByRole('region', { name: 'Negotiation' });
    const card = negotiation.getByRole('listitem').filter({ hasText: title });
    await expect(card).toContainText('USD 5,000.00 est.');
    await expect(card).toContainText('Call buyer about freight');

    await card.getByLabel(`Move ${title} to stage`).selectOption({ label: 'Lost' });
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Save deal' }).click();
    await expect(dialog.getByRole('alert')).toContainText('reason');
    await dialog.getByLabel('Loss reason').fill('Price above competitor');
    await dialog.getByRole('button', { name: 'Save deal' }).click();
    await expect(dialog).toBeHidden();
    const lost = page.getByRole('region', { name: 'Lost' }).getByRole('listitem').filter({ hasText: title });
    await expect(lost).toContainText('Price above competitor');
    await expect(lost).not.toContainText('Call buyer about freight · due');
  });
});
