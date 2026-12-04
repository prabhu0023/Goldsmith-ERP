import { expect, test } from '@playwright/test';
import { signIn } from './support/session.ts';
import { FIXTURE_USERS } from './support/users.ts';

/** FR-40-11 flow 10: a lead for a piece the shop already has is linked to that piece, and the lead becomes converted. */
test('lead-create then lead-convert by linking a piece from stock', async ({ page }) => {
  await signIn(page, FIXTURE_USERS.rajesh);

  await page.goto('/lead-create');
  await page.getByLabel('Who is it?').fill('Mr E2E Buyer');
  await page.getByLabel('Phone', { exact: true }).fill('+91 90000 54321');
  await page.getByLabel('Item', { exact: true }).fill('Polki Kada');
  await page.getByLabel('Style', { exact: true }).fill('Polki');
  await page.getByLabel('How many').fill('1');
  await page.getByLabel(/^About, each/).fill('64.2000');
  await page.getByRole('button', { name: 'Create the lead' }).click();

  await page.getByRole('tab', { name: /^All/ }).click();
  await page.getByRole('listitem').filter({ hasText: 'Polki Kada' }).filter({ hasText: 'Mr E2E Buyer' }).getByRole('button', { name: 'Open' }).click();
  await page.getByRole('button', { name: 'Convert this lead' }).click();

  await page.getByRole('button', { name: /^Link TAG-\d+ to this line/ }).click();
  await expect(page.getByText('1 of 1 line routed')).toBeVisible();
  await expect(page.getByText('Every item has been routed one way or the other, so this lead is converted.')).toBeVisible();
});
