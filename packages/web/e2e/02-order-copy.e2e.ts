import { expect, test } from '@playwright/test';
import { dateInDays, signIn } from './support/session.ts';
import { FIXTURE_USERS } from './support/users.ts';

/**
 * FR-40-11 flow 2: staff take a lead at the counter, convert it, and send an order copy to a karigar
 * with the gold issued. The job it makes is the one spec 03 (the karigar's phone) picks up.
 */
test('lead-create, lead-convert and order-copy: issue gold and create a job', async ({ page }) => {
  await signIn(page, FIXTURE_USERS.rajesh);

  await page.goto('/lead-create');
  await page.getByLabel('Who is it?').fill('Mrs E2E Customer');
  await page.getByLabel('Phone', { exact: true }).fill('+91 90000 12345');
  await page.getByLabel('Item', { exact: true }).fill('E2E Temple Haram');
  await page.getByLabel('Style', { exact: true }).fill('Chettinad');
  await page.getByLabel('How many').fill('1');
  await page.getByLabel(/^About, each/).fill('80.0000');
  await page.getByRole('button', { name: 'Create the lead' }).click();

  await expect(page.getByRole('heading', { name: 'Leads', level: 1 })).toBeVisible();
  await page.getByRole('tab', { name: /^All/ }).click();
  const card = page.getByRole('listitem').filter({ hasText: 'E2E Temple Haram' });
  await card.getByRole('button', { name: 'Open' }).click();
  await page.getByRole('button', { name: 'Convert this lead' }).click();

  await page.getByRole('button', { name: /^Make it/ }).click();
  await expect(page.getByRole('heading', { name: 'Order copy to a karigar' })).toBeVisible();
  await page.getByLabel('Purity').selectOption({ index: 1 });
  await page.getByLabel('Gold inside it, after stones (g)').fill('70.0000');
  await page.getByLabel('Allowed to be off by (g)').fill('0.5000');
  await page.getByLabel('Who makes it').selectOption({ label: 'Lakshmi Devi · KG-01' });
  await page.getByLabel('Due date').fill(dateInDays(10));
  await page.getByLabel(/^Pure gold issued/).fill('75.0000');
  await page.getByRole('button', { name: 'Send the order copy' }).click();

  await expect(page.getByText(/Order copy sent\. MO-[\w-]+ is on Lakshmi Devi/)).toBeVisible();
  await expect(page.getByText('1 of 1 line routed')).toBeVisible();
});
