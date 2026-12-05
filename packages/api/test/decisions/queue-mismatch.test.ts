/**
 * EP-32-S3: the mismatch card of the owner's queue: BATCH-2026-044 from Mahesh Soni with the gap,
 * the pieces held back, measured against expected pure gold, the stop time and his average over
 * his last six released parcels; and the card going once the owner answers.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { atVersion, PARCEL, stoppedParcel } from '../match-gate/match-gate-helpers.js';
import type { Harness } from '../support/api-harness.js';
import { addLakshmi, addReleasedGaps, badgesOf, newDecisionsShop, queueOf, startDecisionsHarness } from './decisions-test-helpers.js';

describeDb('EP-32-S3 mismatched parcels with the karigar\'s recent average', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startDecisionsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  /** BATCH-2026-044 stopped 138 mg short, "submitted 09:12" (03:42 UTC) on the day. */
  async function stopped() {
    const s = await newDecisionsShop(h);
    await stoppedParcel(h, s);
    await h.pool.query(`update parcels set stopped_at = '2026-11-21T03:42:00Z' where shop_id = $1 and code = $2`, [s.shop.shopId, PARCEL]);
    return s;
  }

  it('AC1: the card reads "will not weigh up · 138 mg short" with the karigar, 12 pieces, both weights and the stop time', async () => {
    const s = await stopped();
    const [card] = (await queueOf(h, s)).cards;
    expect(card).toMatchObject({
      key: 'BATCH-2026-044',
      kind: 'parcel_mismatch',
      block: 'blocking',
      title: 'BATCH-2026-044 will not weigh up · 138 mg short',
      detail: 'Mahesh Soni · 12 pieces frozen · 447.1620 g vs 447.3000 g expected · submitted 09:12',
      problemId: null,
    });
  });

  it('AC2: six released gaps averaging 310 units add "His last six parcels averaged 31 mg." (the seventh, older gap is ignored)', async () => {
    const s = await stopped();
    await addReleasedGaps(h, s, 'BATCH-2026-1', [100, 520, 300, 300, 300, 340, 9000]);
    const [card] = (await queueOf(h, s)).cards;
    expect(card.note).toBe('His last six parcels averaged 31 mg. Staff cannot release this one, only you can.');
  });

  it('AC2: 315 units rounds half up to 32 mg', async () => {
    const s = await stopped();
    await addReleasedGaps(h, s, 'BATCH-2026-2', [315]);
    expect((await queueOf(h, s)).cards[0].note).toBe('His last parcel averaged 32 mg. Staff cannot release this one, only you can.');
  });

  it('AC3: two released parcels say how many; none leaves the line out (reading 4: words to ten)', async () => {
    const s = await stopped();
    expect((await queueOf(h, s)).cards[0].note).toBeNull();
    await addReleasedGaps(h, s, 'BATCH-2026-3', [300, 320]);
    expect((await queueOf(h, s)).cards[0].note).toBe('His last two parcels averaged 31 mg. Staff cannot release this one, only you can.');
  });

  it('AC3: only his own parcels count, not another karigar\'s', async () => {
    const s = await stopped();
    const other = await addLakshmi(h, s);
    await addReleasedGaps(h, s, 'BATCH-2026-4', [5000], other);
    expect((await queueOf(h, s)).cards[0].note).toBeNull();
  });

  it('AC4: the action opens parcel-clear for the parcel and the badge counts the card as 1', async () => {
    const s = await stopped();
    const q = await queueOf(h, s);
    expect(q.cards[0].action).toEqual({ label: 'Open it', route: 'parcel-clear', params: { parcelId: 'BATCH-2026-044' } });
    expect(q.total).toBe(1);
    expect((await badgesOf(h, s)).decisions).toBe(1);
  });

  it('AC5: once the owner sends the parcel back the card is gone', async () => {
    const s = await stopped();
    expect((await atVersion(h, s, 'ownerSendBack', {}, s.owner)).status).toBe(200);
    expect(await queueOf(h, s)).toMatchObject({ cards: [], total: 0 });
  });

  it('AC5: once the owner accepts the loss the card is gone', async () => {
    const s = await stopped();
    const res = await atVersion(h, s, 'ownerAcceptLoss', { reason: 'kemp stones lost in setting' }, s.owner);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await queueOf(h, s)).toMatchObject({ cards: [], total: 0 });
  });

  it('AC5: a re-check of a tag takes the parcel off the queue while it is rechecking', async () => {
    const s = await stopped();
    const res = await atVersion(h, s, 'ownerRecheckTag', { tagNo: 'TAG-9112' }, s.owner);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await queueOf(h, s)).total).toBe(0);
  });
});
