import { expect, test } from '@playwright/test';
import { signIn } from './support/session.ts';
import { FIXTURE_USERS } from './support/users.ts';

/** FR-40-11 flow 8: a piece is taken out of stock at one counter; the second staff browser, which had it listed, is told it is taken. */
test('stock-out of a piece, then "already taken" for the second staff browser', async ({ browser }) => {
  const rajesh = await (await browser.newContext()).newPage();
  const deepak = await (await browser.newContext()).newPage();
  await signIn(rajesh, FIXTURE_USERS.rajesh);
  await signIn(deepak, FIXTURE_USERS.deepak);

  for (const page of [rajesh, deepak]) {
    await page.goto('/stock-out');
    await page.getByLabel('Scan another tag').fill('TAG-9012');
    await page.getByRole('button', { name: 'Add it' }).click();
    await expect(page.getByText('Meenakari Pendant')).toBeVisible();
  }

  await rajesh.getByLabel('Reference number').fill('REF-E2E-0001');
  await rajesh.getByLabel(/^Tax invoice number/).fill('INV-E2E-0001');
  await rajesh.getByRole('button', { name: 'Take them out of stock' }).click();
  await expect(rajesh.getByText(/^Done\. 1 piece/)).toBeVisible();

  await expect(deepak.getByText(/TAG-9012 was sold by Rajesh Verma/)).toBeVisible();
  await expect(deepak.getByRole('button', { name: 'Take them out of stock' })).toBeDisabled();
  await rajesh.context().close();
  await deepak.context().close();
});
