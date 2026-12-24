import { expect, test } from '@playwright/test';
import { mailboxLink } from './support/api.ts';
import { FIXTURE_PASSWORD } from './support/env.ts';
import { signIn, signInWith } from './support/session.ts';
import { FIXTURE_USERS } from './support/users.ts';

const SHOTS = '../../test-results/multi-owner';

/** EP-05-S9: the owner adds a second owner, who activates, signs in and sees the owner screens. */
test('the owner adds a second owner who signs in with their own login', async ({ page }) => {
  const email = 'e2e.second.owner@example.com';
  await signIn(page, FIXTURE_USERS.owner);
  await page.goto('/staff-new');
  await page.getByLabel('Name').fill('Meera Iyer');
  await page.getByLabel(/^Phone/).fill('90030 71199');
  await page.getByLabel(/^Email/).fill(email);
  await page.getByRole('radio', { name: /Owner/ }).click();
  await expect(page.getByText('An owner has the same rights as you, including adding and removing other owners.')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/1-add-form-owner-picked.png`, fullPage: true });
  await page.getByRole('button', { name: 'Add this staff member' }).click();
  await expect(page.getByText('Meera Iyer').first()).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/2-directory-two-owners.png`, fullPage: true });

  const link = await mailboxLink(page.request, email);
  await page.context().clearCookies();
  await page.goto(link);
  await page.getByLabel(/^New password/).fill(FIXTURE_PASSWORD);
  await page.getByRole('button', { name: 'Set password' }).click();
  await page.getByRole('button', { name: 'Go to sign in' }).click();
  await signInWith(page, '90030 71199', FIXTURE_PASSWORD);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Decisions');
  await page.screenshot({ path: `${SHOTS}/3-second-owner-decisions.png`, fullPage: true });

  await page.goto('/staff-directory');
  await expect(page.getByText('Sanjay Seth').first()).toBeVisible();
  await expect(page.getByText('Meera Iyer').first()).toBeVisible();
  await expect(page.getByText('Add a staff member').first()).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/4-second-owner-staff-directory.png`, fullPage: true });
});
