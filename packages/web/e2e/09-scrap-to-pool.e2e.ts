import { expect, test, type Page } from '@playwright/test';
import { callOp } from './support/api.ts';
import { signIn } from './support/session.ts';
import { FIXTURE_USERS } from './support/users.ts';

/** The pool shown on the metal pool screen, in units of 0.0001 g (digits only, no float arithmetic). */
async function poolUnits(page: Page): Promise<bigint> {
  await page.goto('/metal-pool');
  const shown = page.locator('p', { hasText: 'g in the metal pool' }).first();
  await expect(shown).toBeVisible();
  const text = (await shown.textContent()) ?? '';
  const match = /(-?\d+)\.(\d{4})\s*g in the metal pool/.exec(text.replace(/,/g, ''));
  if (!match) throw new Error(`No pool balance in "${text}"`);
  return BigInt(`${match[1]}${match[2]}`);
}

/** Turn the shop's metal pool on (it is off by default; setup only, through the owner's session). */
async function switchPoolOn(page: Page): Promise<void> {
  const read = await callOp<{ version: number; settings: { metalPoolEnabled: boolean } }>(page.request, 'readSettings', {});
  if (read.settings.metalPoolEnabled) return;
  await callOp(page.request, 'setSetting', { key: 'metalPoolEnabled', value: true, version: read.version });
}

/** FR-40-11 flow 9 and S12 AC3: the owner scraps TAG-7701 (78.4000 g of pure gold) and the pool shown rises by exactly that. */
test('scrap-decision: TAG-7701 goes to the pool, which rises by 78.4000 g', async ({ page }) => {
  await signIn(page, FIXTURE_USERS.owner);
  await switchPoolOn(page);
  const before = await poolUnits(page);

  await page.goto('/scrap-decision');
  await page.getByRole('listitem').filter({ hasText: 'TAG-7701' }).getByRole('button', { name: 'Open' }).click();
  await expect(page.getByText('78.4000 g').first()).toBeVisible();
  await page.getByRole('button', { name: 'Mark it scrapped' }).click();
  await expect(page.getByRole('heading', { name: 'Showroom stock' })).toBeVisible();

  const after = await poolUnits(page);
  expect(after - before).toBe(784000n);
});
