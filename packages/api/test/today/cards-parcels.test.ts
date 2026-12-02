/**
 * EP-31-S5: one card per open parcel: not weighed, pieces still untagged, or fully tagged and
 * ready to match, each with the action for its next intake step; none once released.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { newParcelShop } from '../parcels/parcel-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { addLakshmi, cardsOf, DAY, HOUR, openParcel } from './today-test-helpers.js';
describeDb('EP-31-S5 parcels waiting to be weighed, tagged or matched', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });
  it('AC1: a parcel with no weighing is a gold card that opens parcel-arrival', async () => {
    const s = await newParcelShop(h);
    await openParcel(h, s, 'BATCH-2026-046', await addLakshmi(h, s.shop), { weighed: false });
    expect(await cardsOf(h, s.staff)).toEqual([
      {
        key: 'BATCH-2026-046',
        kind: 'parcel_unweighed',
        tone: 'gold',
        title: 'BATCH-2026-046 from Lakshmi Devi has not been weighed',
        detail: 'Weigh the whole parcel before anything is tagged.',
        action: { label: 'Weigh it', route: 'parcel-arrival', params: { parcelId: 'BATCH-2026-046' } },
      },
    ]);
  });
  it('AC2: a weighed parcel of 12 with 3 tagged has 9 pieces untagged and opens parcel-tag', async () => {
    const s = await newParcelShop(h);
    await openParcel(h, s, 'BATCH-2026-043', await addLakshmi(h, s.shop), { arrivedAgoMs: DAY + HOUR, tagged: 3 });
    expect(await cardsOf(h, s.staff)).toEqual([
      {
        key: 'BATCH-2026-043',
        kind: 'parcel_untagged',
        tone: 'wait',
        title: '9 pieces still untagged in BATCH-2026-043',
        detail: "Lakshmi Devi's parcel · arrived 1 day ago. Tag them to finish reconciling the parcel weight.",
        action: { label: 'Tag pieces', route: 'parcel-tag', params: { parcelId: 'BATCH-2026-043' } },
      },
    ]);
  });
  it('AC3: all 12 tagged reads "fully tagged and ready to match" and opens parcel-match', async () => {
    const s = await newParcelShop(h);
    await openParcel(h, s, 'BATCH-2026-043', await addLakshmi(h, s.shop), { tagged: 12 });
    expect(await cardsOf(h, s.staff)).toEqual([
      {
        key: 'BATCH-2026-043',
        kind: 'parcel_ready',
        tone: 'gold',
        title: 'BATCH-2026-043 is fully tagged and ready to match',
        detail: "Lakshmi Devi's parcel · 12 pieces. Check it and release it to the showcase.",
        action: { label: 'Match and release', route: 'parcel-match', params: { parcelId: 'BATCH-2026-043' } },
      },
    ]);
  });
  it('AC4: a released parcel has no card', async () => {
    const s = await newParcelShop(h);
    await openParcel(h, s, 'BATCH-2026-043', await addLakshmi(h, s.shop), { tagged: 12 });
    expect(await cardsOf(h, s.staff)).toHaveLength(1);
    await h.pool.query(`update parcels set status = 'released' where shop_id = $1`, [s.shop.shopId]);
    expect(await cardsOf(h, s.staff)).toEqual([]);
  });
  it('AC5: one piece untagged is singular', async () => {
    const s = await newParcelShop(h);
    await openParcel(h, s, 'BATCH-2026-043', await addLakshmi(h, s.shop), { tagged: 11 });
    expect((await cardsOf(h, s.staff))[0].title).toBe('1 piece still untagged in BATCH-2026-043');
  });
  it('rule: one card per open parcel, three parcels at three steps', async () => {
    const s = await newParcelShop(h);
    const lakshmi = await addLakshmi(h, s.shop);
    await openParcel(h, s, 'BATCH-2026-046', lakshmi, { weighed: false });
    await openParcel(h, s, 'BATCH-2026-043', lakshmi, { tagged: 3 });
    await openParcel(h, s, 'BATCH-2026-047', lakshmi, { tagged: 12, firstTag: 9201 });
    const cards = await cardsOf(h, s.staff);
    expect(cards.map((c) => [c.key, c.kind]).sort()).toEqual([
      ['BATCH-2026-043', 'parcel_untagged'],
      ['BATCH-2026-046', 'parcel_unweighed'],
      ['BATCH-2026-047', 'parcel_ready'],
    ]);
  });
});
