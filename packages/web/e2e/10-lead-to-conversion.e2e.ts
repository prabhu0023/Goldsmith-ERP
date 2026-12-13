import { expect, test } from '@playwright/test';
import { signIn } from './support/session.ts';
import { FIXTURE_USERS } from './support/users.ts';
/**
 * FR-40-11 flow 10: a lead for pieces the shop already has is sold from stock (EP-30). Two pieces
 * are linked to the line, then sold from the lead with a reference and an invoice number; the lead
 * becomes converted only once they are sold. The phone is the seeded customer Meera Iyer's, so the
 * server links her to the lead and the sale needs no customer pick.
 */
test('lead-create, link two pieces from stock, sell them, and the lead is converted', async ({ page }) => {
  await signIn(page, FIXTURE_USERS.rajesh);
  await page.goto('/lead-create');
  await page.getByLabel('Who is it?').fill('Meera Iyer');
  await page.getByLabel('Phone', { exact: true }).fill('+91 98401 55501');
  await page.getByLabel('Item', { exact: true }).fill('Polki Kada');
  await page.getByLabel('Style', { exact: true }).fill('Polki');
  await page.getByLabel('How many').fill('2');
  await page.getByLabel(/^About, each/).fill('45.0000');
  await page.getByRole('button', { name: 'Create the lead' }).click();
  await page.getByRole('tab', { name: /^All/ }).click();
  await page.getByRole('listitem').filter({ hasText: 'Polki Kada' }).filter({ hasText: 'Meera Iyer' }).getByRole('button', { name: 'Open' }).click();
  await page.getByRole('button', { name: 'Convert this lead' }).click();
  await page.getByRole('button', { name: /^Link TAG-\d+ to this line/ }).click();
  await expect(page.getByText('1 of 2 pieces linked')).toBeVisible();
  await page.getByRole('button', { name: /^Link TAG-\d+ to this line/ }).click();
  await expect(page.getByText('2 of 2 pieces linked')).toBeVisible();
  // Linking alone does not convert a stock lead, and it cannot be made too.
  await expect(page.getByText('0 of 1 line sold')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Make it — order to karigar' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Sell these pieces' }).click();
  await expect(page.getByText('For a lead')).toBeVisible();
  await expect(page.getByText(/^Sold to Meera Iyer/)).toBeVisible();
  await page.getByLabel('Reference number').fill('REF-E2E-0010');
  await page.getByLabel(/^Tax invoice number/).fill('INV-E2E-0010');
  await page.getByRole('button', { name: 'Take them out of stock' }).click();
  await expect(page.getByText(/^Done\. 2 pieces/)).toBeVisible();
  await page.getByRole('button', { name: /^Back to lead LD-/ }).click();
  await expect(page.getByText('1 of 1 line sold')).toBeVisible();
  await expect(page.getByText('Every item has been sold from stock, so this lead is converted.')).toBeVisible();
});
