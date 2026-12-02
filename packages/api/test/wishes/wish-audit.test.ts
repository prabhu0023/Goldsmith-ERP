/**
 * The auto-send switch's audit entry (EP-33-S13 AC4, through EP-13-S7's Set Setting): Sanjay
 * switching "Send wishes automatically at 9 am" on writes one setting_changed entry; Rajesh is
 * refused and nothing is written. S13 AC1, AC2 and AC5 are in send-wishes.test.ts and
 * wishes-auto-send.test.ts; AC3 is in wish-templates.test.ts.
 */
import { expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { startWishesHarness, type WishesHarness } from './wish-test-helpers.js';
const settingEntries = async (h: WishesHarness) =>
  (
    await h.pool.query(
      `select actor_name, actor_role, kind, summary from audit_entries
        where shop_id = $1 and kind = 'setting_changed' order by at, id`,
      [h.shop.shopId],
    )
  ).rows;
const settingsVersion = async (h: WishesHarness) =>
  (await h.pool.query<{ version: number }>('select version from settings where shop_id = $1', [h.shop.shopId])).rows[0].version;
describeDb('Auto-send switch audit (EP-33-S13 AC4)', () => {
  it('EP-33-S13 AC4: Sanjay switches auto-send on: one setting_changed "autoSendWishes false → true"; Rajesh is refused and writes nothing', async () => {
    const h = await startWishesHarness();
    try {
      const staff = await h.call('setSetting', { key: 'autoSendWishes', value: true, version: await settingsVersion(h) }, { session: h.session });
      expect(staff).toEqual({ status: 403, body: { code: 'forbidden', message: 'Only the owner can change the shop rules.' } });
      expect(await settingEntries(h)).toEqual([]);
      const owner = await h.asOwner('setSetting', { key: 'autoSendWishes', value: true, version: await settingsVersion(h) });
      expect(owner).toEqual({ status: 200, body: { ok: true } });
      expect(await settingEntries(h)).toEqual([
        { actor_name: 'Sanjay Seth', actor_role: 'owner', kind: 'setting_changed', summary: 'autoSendWishes false → true' },
      ]);
      const queue = await h.call('listWishesQueue', {}, { session: h.session });
      expect(queue.body.autoSend).toBe(true);
    } finally {
      await h.close();
    }
  });
});
