import { expect, test } from '@playwright/test';
import { signIn } from './support/session.ts';
import { FIXTURE_USERS } from './support/users.ts';

/** FR-40-11 flow 5: the stopped parcel BATCH-2026-044 (gold 138 mg short) is cleared by the owner and released with the loss booked. */
test('parcel-clear: the owner clears the mismatch on BATCH-2026-044', async ({ page }) => {
  await signIn(page, FIXTURE_USERS.owner);

  await page.goto('/parcels');
  const card = page.getByRole('listitem').filter({ hasText: 'BATCH-2026-044' });
  await card.getByRole('button').click();
  await page.getByRole('button', { name: "Open the owner's screen" }).click();

  await expect(page.getByRole('heading', { name: 'BATCH-2026-044 will not add up' })).toBeVisible();
  await page.getByLabel(/^Reason/).fill('Polishing loss within what Mahesh normally loses.');
  await page.getByRole('button', { name: 'Release with the loss booked' }).click();

  await expect(page.getByText(/Released by Sanjay Seth/)).toBeVisible();
  await expect(page.getByText(/The owner accepted the loss/)).toBeVisible();
});
