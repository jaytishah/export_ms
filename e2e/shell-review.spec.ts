import { expect, test, type Page } from '@playwright/test';
import { signIn, signInAsSales } from './helpers';

// Regressions found in the final review of the top-header redesign.

const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: number[], b: number[]) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const rgbOf = async (page: Page, text: string) =>
  (await page.getByText(text, { exact: true }).first().evaluate((e) => getComputedStyle(e).color)).match(/\d+/g)!.slice(0, 3).map(Number);

test('owner pages: sticky side panel clears the header; dark-panel labels stay readable', async ({ page }) => {
  await signIn(page);

  await test.step('dark shipment panel label meets 4.5:1 on navy-950', async () => {
    await expect(page.getByText('At destination port', { exact: true }).first()).toBeVisible();
    expect(contrast(await rgbOf(page, 'At destination port'), [0x11, 0x15, 0x1d])).toBeGreaterThanOrEqual(4.5);
  });

  await test.step('enquiry side panel stays below the header when scrolled', async () => {
    await page.goto('/sales/enquiries');
    await page.getByRole('row').filter({ hasText: 'Demo: Doha tower lobby' }).getByRole('link', { name: 'Open workflow' }).click();
    const aside = page.getByRole('complementary', { name: 'Deal, tasks and samples' });
    await expect(aside).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 900));
    await page.waitForTimeout(300);
    const header = (await page.locator('header').first().boundingBox())!;
    const panel = (await aside.boundingBox())!;
    expect(panel.y).toBeGreaterThanOrEqual(header.y + header.height);
  });
});

test('phone header still hides after tapping a tab', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAsSales(page);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Sales', exact: true }).click();
  await expect(page).toHaveURL(/\/sales\/enquiries$/);
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home', exact: true }).click();
  const header = page.locator('header').first();
  await page.evaluate(() => window.scrollTo(0, 700));
  await expect.poll(async () => { const b = (await header.boundingBox())!; return b.y + b.height; }).toBeLessThanOrEqual(0);
});

test('the old page never paints over the header during a page change', async ({ page }) => {
  await signInAsSales(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Animation.enable');
  await page.evaluate(() => window.scrollTo(0, 600));
  await page.waitForTimeout(300);
  const logo = { x: 0, y: 0, width: 130, height: 50 };
  const before = (await page.screenshot({ clip: logo })).toString('base64');
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.02 });
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Sales', exact: true }).click({ noWaitAfter: true });
  await page.waitForTimeout(250);
  const during = (await page.screenshot({ clip: logo, animations: 'allow' })).toString('base64');
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 });
  // Compare pixels in the page: share of logo-area pixels that changed during the transition.
  const changed = await page.evaluate(async ([a, b]) => {
    const load = async (s: string) => { const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob()); const c = new OffscreenCanvas(bmp.width, bmp.height); const x = c.getContext('2d')!; x.drawImage(bmp, 0, 0); return x.getImageData(0, 0, bmp.width, bmp.height).data; };
    const [p, q] = [await load(a), await load(b)];
    let diff = 0; for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 30) diff++;
    return diff / (p.length / 4);
  }, [before, during]);
  expect(changed).toBeLessThan(0.02);
});
