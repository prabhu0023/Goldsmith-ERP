import { expect, test } from '@playwright/test';
import { signIn } from './support/session.ts';
import { FIXTURE_USERS } from './support/users.ts';
/**
 * The owner-snapshot tiles on Decisions open their pages. All five tiles show whatever the seed holds
 * (zeros included), so this spec does not depend on seed content.
 */
test('the snapshot tiles open their pages', async ({ page }) => {
  await signIn(page, FIXTURE_USERS.owner);
  const tiles: [RegExp, RegExp | string][] = [
    [/Stock on hand/, 'Showroom stock'],
    [/Sold and lost enquiries/, /stock-out/],
    [/Lead conversion/, 'Leads'],
    [/Jobs due this week/, 'Karigar jobs'],
  ];
  for (const [button, heading] of tiles) {
    await page.goto('/decisions');
    await page.getByRole('button', { name: button }).click();
    await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
  }
  // Needs you shows or hides the queue below it: the queue starts shown, one click hides it, the next shows it and moves focus to it.
  await page.goto('/decisions');
  const needsYou = page.getByRole('button', { name: /Needs you/ });
  await expect(needsYou).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByText('Nothing moves until you answer')).toBeVisible();
  await needsYou.click();
  await expect(needsYou).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByText('Nothing moves until you answer')).toBeHidden();
  await needsYou.click();
  await expect(needsYou).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#decision-queue')).toBeFocused();
  await expect(page.getByText('Nothing moves until you answer')).toBeInViewport();
});
