import { expect, type Locator, type Page } from '@playwright/test';
import { FIXTURE_PASSWORD } from './env.ts';
import type { FixtureUser } from './users.ts';
/** Signs in with phone and password on the sign-in screen and waits for the signed-in app. */
export async function signInWith(page: Page, phone: string, password: string): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Phone number').fill(phone);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeHidden();
}
/** Signs in as a fixture user (the runner set their password). */
export const signIn = (page: Page, user: FixtureUser) => signInWith(page, user.phone, FIXTURE_PASSWORD);
/**
 * Opens a screen by its route id as a deep link (`/parcels`), which reloads the app; the session
 * cookie keeps the person signed in. A screen that needs a record is opened from its list instead.
 */
export async function openScreen(page: Page, routeId: string): Promise<void> {
  await page.goto(`/${routeId}`);
}
/** A date `days` days from now as the YYYY-MM-DD a date input takes (the shop's calendar is Asia/Kolkata). */
export function dateInDays(days: number): string {
  const at = new Date(Date.now() + days * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(at);
}
/** Picks the option whose text matches (an option may carry a suffix such as "1 of these still to tag"). */
export async function pickOption(select: Locator, text: RegExp): Promise<void> {
  const value = await select.locator('option').filter({ hasText: text }).first().getAttribute('value');
  if (value === null) throw new Error(`No option matches ${text}`);
  await select.selectOption(value);
}
