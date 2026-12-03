import { expect, test } from '@playwright/test';
import { signIn } from './support/session.ts';
import { FIXTURE_USERS } from './support/users.ts';

/** FR-40-11 flow 3: the karigar accepts the job spec 02 sent, works it and hands it over, on the phone screen. */
test('k-jobs: the karigar accepts and hands over', async ({ page }) => {
  await signIn(page, FIXTURE_USERS.lakshmi);

  await page.getByRole('button', { name: /E2E Temple Haram/ }).click();
  await expect(page.getByRole('heading', { name: 'Will you make this?' })).toBeVisible();
  await page.getByRole('button', { name: 'Accept this job' }).click();

  await page.getByRole('button', { name: 'Working on it' }).click();
  await page.getByRole('button', { name: 'Ready for checking' }).click();
  await page.getByRole('button', { name: 'Sent to the showroom' }).click();
  await expect(page.getByText('Sent. The desk will weigh it when it arrives.')).toBeVisible();
});
