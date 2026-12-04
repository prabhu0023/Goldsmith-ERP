import { expect, test } from '@playwright/test';
import { signIn } from './support/session.ts';
import { FIXTURE_USERS } from './support/users.ts';

/**
 * FR-40-11 flow 7: staff propose a change to a tag, the owner asks for the code. The apply step
 * cannot run in a browser: the code goes to WhatsApp only (the stub keeps it in memory and no
 * route shows it), so applying it is marked fixme.
 */
test('edit-propose by staff and the owner sends the code', async ({ browser }) => {
  const staff = await (await browser.newContext()).newPage();
  const owner = await (await browser.newContext()).newPage();
  await signIn(staff, FIXTURE_USERS.rajesh);
  await signIn(owner, FIXTURE_USERS.owner);

  await staff.goto('/stock');
  await staff.getByLabel('Search tag, HUID, name or collection').fill('TAG-9040');
  await staff.getByRole('button', { name: /TAG-9040/ }).click();
  await staff.getByRole('button', { name: 'Edit tag' }).click();
  await staff.getByLabel('To', { exact: true }).fill('13.8600');
  await staff.getByLabel(/^Why\?/).fill('Re-weighed on the calibrated balance this morning, reads 40 mg lighter than the tag.');
  await staff.getByRole('button', { name: 'Send to the owner' }).click();
  await expect(staff.getByRole('heading', { name: 'Sent to the owner' })).toBeVisible();

  await owner.goto('/edit-apply');
  const card = owner.getByRole('listitem').filter({ hasText: 'TAG-9040' });
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Send the code' }).click();
  await expect(owner.getByText('3 · Apply it')).toBeVisible();
  await staff.context().close();
  await owner.context().close();
});

test.fixme('FU-EP40-02 the code goes to WhatsApp only: the owner applies the change with the code', async () => {
  // Opens when a test route or a stub read exposes the code: type the six digits on edit-apply,
  // apply, and see the new weight on the tag.
});
