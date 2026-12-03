import { expect, type Locator, test, type Page } from '@playwright/test';
import { signIn } from './support/session.ts';
import { FIXTURE_USERS } from './support/users.ts';

/** A screen must be on screen within this long of the page request (EP-40-S12 AC4). */
const LOAD_LIMIT_MS = 2000;

/** Deep-links to a screen and returns the Navigation Timing figures once its heading is on screen. */
async function measure(page: Page, path: string, ready: (page: Page) => Locator) {
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(ready(page).first()).toBeVisible();
  return page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
    return {
      loadEventEndMs: Math.round(nav.loadEventEnd - nav.startTime),
      contentVisibleMs: Math.round(performance.now()),
    };
  });
}

/**
 * FR-40-11 flow 11 and S12 AC4: today, decisions, stock, parcels and leads load in under 2 s.
 * Each screen is visited once first so the dev server has compiled it (the figures are a dev
 * server's, not a production build's). `decisions` is still a prototype screen.
 */
test('the five main screens load in under 2 s', async ({ browser }, testInfo) => {
  const staff = await (await browser.newContext()).newPage();
  const owner = await (await browser.newContext()).newPage();
  await signIn(staff, FIXTURE_USERS.rajesh);
  await signIn(owner, FIXTURE_USERS.owner);
  const screens = [
    { name: 'today', page: staff, path: '/today', ready: (p: Page) => p.getByText('Pure gold on the floor') },
    { name: 'decisions (prototype screen)', page: owner, path: '/decisions', ready: (p: Page) => p.getByRole('heading', { level: 1 }) },
    { name: 'stock', page: staff, path: '/stock', ready: (p: Page) => p.locator('h2') },
    { name: 'parcels', page: staff, path: '/parcels', ready: (p: Page) => p.getByText(/^Open parcels · \d+/) },
    { name: 'leads', page: staff, path: '/leads', ready: (p: Page) => p.getByRole('tab', { name: /^Needs a glance · \d+/ }) },
  ];
  for (const s of screens) await measure(s.page, s.path, s.ready);

  const slow: string[] = [];
  for (const s of screens) {
    const t = await measure(s.page, s.path, s.ready);
    testInfo.annotations.push({ type: `load-ms ${s.name}`, description: `content ${t.contentVisibleMs}, load event ${t.loadEventEndMs}` });
    console.log(`S12 AC4: ${s.name} content visible after ${t.contentVisibleMs} ms (load event ${t.loadEventEndMs} ms)`);
    if (Math.max(t.contentVisibleMs, t.loadEventEndMs) >= LOAD_LIMIT_MS) slow.push(`${s.name}: ${t.contentVisibleMs} ms`);
  }
  expect(slow, 'screens at or over 2 s').toEqual([]);
  await staff.context().close();
  await owner.context().close();
});
