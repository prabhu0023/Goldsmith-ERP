import { expect, test } from '@playwright/test';
import { pickOption, signIn } from './support/session.ts';
import { FIXTURE_USERS } from './support/users.ts';

/** The saved tag must reach the second staff page within this long (EP-40-S12 AC2: 1 s plus a 500 ms allowance). */
const LIVE_LIMIT_MS = 1500;

/**
 * FR-40-11 flow 4: a parcel arrives, two staff tag it at the same time, the pieces are checked and
 * the weights match exactly, so staff release it. New tags are the TAG-MMYY-NNNN numbers the shop suggests.
 */
test('parcel-arrival, parcel-tag by two staff, parcel-qc and parcel-match exact', async ({ browser }, testInfo) => {
  const rajesh = await (await browser.newContext()).newPage();
  const deepak = await (await browser.newContext()).newPage();
  await signIn(rajesh, FIXTURE_USERS.rajesh);
  await signIn(deepak, FIXTURE_USERS.deepak);

  // Rajesh weighs the parcel (30.0000 g on the scale, 3.0000 g of stones) and lists two items.
  await rajesh.goto('/parcel-arrival');
  await rajesh.getByLabel('Which karigar?').selectOption({ label: 'Mahesh Soni · KG-02' });
  await rajesh.getByLabel('Order reference (if there is one)').fill('PO-E2E-0001');
  await rajesh.getByLabel('Everything', { exact: true }).fill('30.0000');
  await rajesh.getByLabel('Stones & non-gold').fill('3.0000');
  await rajesh.getByLabel('Kind of item').selectOption({ label: 'Nakas' });
  await rajesh.getByLabel('How many').fill('1');
  await rajesh.getByRole('button', { name: 'Add another kind of item' }).click();
  await rajesh.getByLabel('Another kind').selectOption({ label: 'E.F' });
  await rajesh.getByLabel('How many').nth(1).fill('1');
  await rajesh.getByRole('button', { name: 'Start tagging · 0 of 2' }).click();
  await expect(rajesh.getByRole('heading', { name: 'Tag item 1 of 2' })).toBeVisible();

  // Deepak opens the same parcel from the list.
  await deepak.goto('/parcels');
  const card = deepak.getByRole('listitem').filter({ hasText: 'PO-E2E-0001' });
  await card.getByRole('button').click();
  await expect(deepak.getByRole('heading', { name: 'Tag item 1 of 2' })).toBeVisible();
  await expect(deepak.getByText('Also tagging: Rajesh Verma')).toBeVisible();

  // Rajesh saves item 1; Deepak's page must show it, and the time is recorded (S12 AC2).
  await pickOption(rajesh.getByLabel('Kind of item'), /^Nakas/);
  await rajesh.getByLabel('On the scale now').fill('20.0000');
  await rajesh.getByLabel(/^Stones, kemp, lac/).fill('2.0000');
  const savedAt = Date.now();
  await rajesh.getByRole('button', { name: /^Save tag · go to item 2/ }).click();
  await expect(deepak.getByRole('heading', { name: 'Tag item 2 of 2' })).toBeVisible({ timeout: 5000 });
  const liveMs = Date.now() - savedAt;
  testInfo.annotations.push({ type: 'live-event-ms', description: String(liveMs) });
  console.log(`S12 AC2: Deepak's page showed Rajesh's saved tag after ${liveMs} ms`);
  expect(liveMs).toBeLessThan(LIVE_LIMIT_MS);

  // Deepak saves the last item and lands on the match screen.
  await pickOption(deepak.getByLabel('Kind of item'), /^E\.F/);
  await deepak.getByLabel('On the scale now').fill('10.0000');
  await deepak.getByLabel(/^Stones, kemp, lac/).fill('1.0000');
  await deepak.getByRole('button', { name: /^Save tag · go to match/ }).click();
  await expect(deepak.getByRole('heading', { name: /^BATCH-/ })).toBeVisible();

  // Deepak tags but has no QC switched on: the match screen offers him no check, and says why.
  await expect(deepak.getByRole('button', { name: 'Start checking' })).toHaveCount(0);
  await expect(deepak.getByText(/Checking is done by the owner and the staff the owner has set up for QC/)).toBeVisible();
  // Rajesh has QC on: each piece is checked: re-weigh, hallmark, deductions.
  await rajesh.goto(deepak.url());
  await rajesh.getByRole('button', { name: 'Start checking' }).click();
  await expect(rajesh.getByText('Piece 1 of 2', { exact: true })).toBeVisible();
  await rajesh.getByLabel('You re-weigh').fill('20.0000');
  await rajesh.getByLabel(/I read the hallmark/).check();
  await rajesh.getByLabel(/I looked at the stones/).check();
  await rajesh.getByRole('button', { name: /^Checked — on to piece 2/ }).click();
  await expect(rajesh.getByText('Piece 2 of 2', { exact: true })).toBeVisible();
  await rajesh.getByLabel('You re-weigh').fill('10.0000');
  await rajesh.getByLabel(/There is no hallmark on this piece/).check();
  await rajesh.getByLabel(/I looked at the stones/).check();
  await rajesh.getByRole('button', { name: 'Checked', exact: true }).click();

  // The weights agree to the last digit, so staff release it.
  await expect(rajesh.getByText('Everything matches')).toBeVisible();
  await rajesh.getByRole('button', { name: /^Release / }).click();
  await expect(rajesh.getByText(/Released by Rajesh Verma/)).toBeVisible();
  await rajesh.context().close();
  await deepak.context().close();
});
