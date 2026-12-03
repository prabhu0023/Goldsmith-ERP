import { expect, test } from '@playwright/test';
import { signIn } from './support/session.ts';
import { FIXTURE_USERS } from './support/users.ts';

/**
 * FR-40-11 flow 6: staff stop the line on BATCH-2026-046 and the parcel stops; the owner starts it again.
 * The wired parcel screens carry the clear button, so that part runs here. Clearing from the
 * `decisions` screen cannot run: it is still a prototype screen until EP-32.
 */
test('stop the line on a parcel, then the owner clears it', async ({ browser }) => {
  const staff = await (await browser.newContext()).newPage();
  const owner = await (await browser.newContext()).newPage();
  await signIn(staff, FIXTURE_USERS.rajesh);
  await signIn(owner, FIXTURE_USERS.owner);

  await staff.goto('/parcels');
  await staff.getByRole('listitem').filter({ hasText: 'BATCH-2026-046' }).getByRole('button').click();
  await staff.getByRole('button', { name: 'Stop the line' }).click();
  await staff.getByLabel('What is wrong?').fill('Two kemp stones are loose on the Kasu Mala.');
  await staff.getByRole('button', { name: 'Tell the owner' }).click();
  await expect(staff.getByText('Stopped: Two kemp stones are loose on the Kasu Mala.')).toBeVisible();

  await owner.goto('/parcels');
  const card = owner.getByRole('listitem').filter({ hasText: 'BATCH-2026-046' });
  await expect(card.getByText('Stopped', { exact: true })).toBeVisible();
  await card.getByRole('button').click();
  await expect(owner.getByText('Stopped: Two kemp stones are loose on the Kasu Mala.')).toBeVisible();
  await owner.getByRole('button', { name: 'Clear it and start again' }).click();
  await expect(owner.getByText('Stopped: Two kemp stones are loose on the Kasu Mala.')).toBeHidden();
  await staff.context().close();
  await owner.context().close();
});

test.fixme('FU-EP40-03 decisions screen is a prototype: the owner clears the stop from decisions', async () => {
  // Opens when EP-32 wires `decisions` to the server: raise a problem, open Decisions as the owner,
  // clear it there and see the parcel restart.
});
