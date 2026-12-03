import { expect, test } from '@playwright/test';
import { signIn, signInAsSales } from './helpers';

// Regressions found in the final review of the top-header redesign.

test('the enquiry side panel stays below the header when the page scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 640 });
  await signIn(page);
  // A fresh enquiry, so the test does not depend on optional demo data.
  const id = async (kind: string, q: string) => (await (await page.request.get(`/api/v1/masters/${kind}?q=${encodeURIComponent(q)}`)).json()).rows[0].id as string;
  const created = await page.request.post('/api/v1/sales/enquiries', {
    data: { title: `Sticky panel check ${Date.now()}`, buyerId: await id('buyer', 'Gulf Demo'), lines: [{ productId: await id('product', 'TILE-PGVT-6060'), quantity: '100' }] },
  });
  expect(created.ok()).toBe(true);
  await page.goto(`/sales/enquiries/${(await created.json()).id}`);
  const aside = page.getByRole('complementary', { name: 'Deal, tasks and samples' });
  await expect(aside).toBeVisible();
  // Check where the panel sticks, not where it sits after a scroll: at the very bottom of a short page sticky
  // panels are pushed up by their container's end, which is normal and depends on how long the page is.
  const header = (await page.locator('header').first().boundingBox())!;
  const sticky = await aside.evaluate((e) => { const s = getComputedStyle(e); return { position: s.position, top: parseFloat(s.top) }; });
  expect(sticky.position).toBe('sticky');
  expect(sticky.top).toBeGreaterThanOrEqual(header.y + header.height);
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
