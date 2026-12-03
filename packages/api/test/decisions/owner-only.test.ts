/** EP-32-S13: every Decisions read is owner only, answered by the permission list before any handler runs. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addStoppedParcel } from './decisions-test-helpers.js';
import type { Harness } from '../support/api-harness.js';
import { hoursBefore, newDecisionsShop, startDecisionsHarness } from './decisions-test-helpers.js';

const READS = ['readOwnerQueue', 'readWentThroughToday', 'readGoldLocations', 'listKarigarsWorstFirst', 'readAgeingAlert'] as const;
const REFUSED = { status: 403, body: { code: 'forbidden', message: 'Only the owner can see the Decisions screen.' } };

describeDb('EP-32-S13 only the owner sees Decisions', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startDecisionsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  describe.each(READS)('%s', (op) => {
    it('AC1/AC2: staff and karigar are refused with the shared sentence and no payload; the owner gets ok', async () => {
      const s = await newDecisionsShop(h);
      await addStoppedParcel(h, s, 'BATCH-2026-044', { stoppedAt: hoursBefore(1) });
      expect(await h.call(op, {}, { session: s.staff })).toEqual(REFUSED);
      expect(await h.call(op, {}, { session: s.deepak })).toEqual(REFUSED);
      expect(await h.call(op, {}, { session: s.karigar })).toEqual(REFUSED);
      const owner = await h.call(op, {}, { session: s.owner });
      expect(owner.status).toBe(200);
      expect(owner.body.ok).toBe(true);
    });

    it('is refused without a session', async () => {
      expect((await h.call(op, {})).status).toBe(401);
    });
  });

  it('AC4: the rail badge for staff has no `decisions`, and the owner has one', async () => {
    const s = await newDecisionsShop(h);
    const staff = (await h.call('readRailBadges', {}, { session: s.staff })).body.badges as Record<string, number>;
    expect('decisions' in staff).toBe(false);
    const owner = (await h.call('readRailBadges', {}, { session: s.owner })).body.badges as Record<string, number>;
    expect(owner.decisions).toBe(0);
  });

  it('AC5: an owner re-roled to staff is refused on the next read', async () => {
    const s = await newDecisionsShop(h);
    expect((await h.call('readOwnerQueue', {}, { session: s.owner })).status).toBe(200);
    await h.pool.query(`update users set role = 'staff' where shop_id = $1 and name = 'Sanjay Seth'`, [s.shop.shopId]);
    const after = await h.call('readOwnerQueue', {}, { session: s.owner });
    expect([401, 403]).toContain(after.status);
    expect(after.body).not.toHaveProperty('cards');
  });
});
