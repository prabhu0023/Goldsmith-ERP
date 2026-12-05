import { expect, test } from '@playwright/test';
import { mailboxLink } from './support/api.ts';
import { FIXTURE_PASSWORD } from './support/env.ts';
import { signIn, signInWith } from './support/session.ts';
import { FIXTURE_USERS } from './support/users.ts';

/** FR-40-11 flow 1: the owner adds a staff member, the staff member activates by the emailed link and signs in. */
test('activate a new staff member and sign in with phone and password', async ({ page }) => {
  const email = 'e2e.staffer@example.com';
  await signIn(page, FIXTURE_USERS.owner);

  await page.goto('/staff-new');
  await page.getByLabel('Name').fill('Meena Test');
  await page.getByLabel(/^Phone/).fill('90030 71145');
  await page.getByLabel(/^Email/).fill(email);
  await page.getByRole('button', { name: 'Add this staff member' }).click();
  await expect(page.getByText('Meena Test').first()).toBeVisible();

  const link = await mailboxLink(page.request, email);
  await page.context().clearCookies();
  await page.goto(link);
  await expect(page.getByRole('heading', { name: 'Set your password' })).toBeVisible();
  await page.getByLabel(/^New password/).fill(FIXTURE_PASSWORD);
  await page.getByRole('button', { name: 'Set password' }).click();
  await page.getByRole('button', { name: 'Go to sign in' }).click();

  await signInWith(page, '90030 71145', FIXTURE_PASSWORD);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Meena');
});
