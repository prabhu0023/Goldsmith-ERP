/**
 * EP-31-S4: stopped parcels, jobs and pieces as cards on Read Today cards: the mismatch with its
 * gap and held-back count, a parcel stopped by a problem (shown once), a karigar's job problem, a
 * piece problem, and no card once the owner has resolved or cleared it.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { stoppedParcel } from '../match-gate/match-gate-helpers.js';
import { addStaff, newParcelShop } from '../parcels/parcel-test-helpers.js';
import { addJob } from '../live/live-test-helpers.js';
import { clear, HALLMARK, LOOSE, raise, stockPiece } from '../problems/problem-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { addLakshmi, addVijay, before, cardsOf, MIN, openParcel } from './today-test-helpers.js';
describeDb('EP-31-S4 stopped parcels, jobs and pieces as cards', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });
  it('AC1: BATCH-2026-044 stopped 138 mg short with 12 pieces reads as the story says, with Open parcel on parcel-match', async () => {
    const s = await newParcelShop(h);
    await stoppedParcel(h, s);
    await h.pool.query('update parcels set stopped_at = $2 where shop_id = $1', [s.shop.shopId, before(20 * MIN)]);
    expect(await cardsOf(h, s.staff)).toEqual([
      {
        key: 'BATCH-2026-044',
        kind: 'parcel_mismatch',
        tone: 'stop',
        title: 'Parcel from Mahesh Soni is 138 mg short',
        detail: 'BATCH-2026-044 · 12 pieces held back from the showcase. Only the owner can release this. Sent to him 20 minutes ago.',
        action: { label: 'Open parcel', route: 'parcel-match', params: { parcelId: 'BATCH-2026-044' } },
      },
    ]);
  });
  it('AC1: scrapped pieces are not counted as held back', async () => {
    const s = await newParcelShop(h);
    await stoppedParcel(h, s);
    await h.pool.query(`update pieces set status = 'scrapped' where shop_id = $1 and tag_no in ('TAG-9101', 'TAG-9102')`, [s.shop.shopId]);
    const [card] = await cardsOf(h, s.staff);
    expect(card.detail).toContain('10 pieces held back from the showcase.');
  });
  it('AC2: a parcel stopped by a raised problem reads "is stopped", once, with no problem card beside it', async () => {
    const s = await newParcelShop(h);
    const lakshmi = await addLakshmi(h, s.shop);
    await openParcel(h, s, 'BATCH-2026-045', lakshmi, { weighed: false });
    expect((await raise(h, s.staff, 'parcel', 'BATCH-2026-045')).status).toBe(200);
    expect(await cardsOf(h, s.staff)).toEqual([
      {
        key: 'BATCH-2026-045',
        kind: 'parcel_problem',
        tone: 'stop',
        title: 'Parcel BATCH-2026-045 from Lakshmi Devi is stopped',
        detail: 'Someone raised a problem on it. Only the owner can start it again.',
        action: { label: 'Open parcel', route: 'parcel-match', params: { parcelId: 'BATCH-2026-045' } },
      },
    ]);
  });
  it('AC2: a mismatch parcel that also has a problem is the problem card, not the mismatch card', async () => {
    const s = await newParcelShop(h);
    await stoppedParcel(h, s);
    expect((await raise(h, s.staff, 'parcel', 'BATCH-2026-044', 'Parcel is 138 mg under. Please check.')).status).toBe(200);
    expect((await cardsOf(h, s.staff)).map((c) => [c.key, c.kind])).toEqual([['BATCH-2026-044', 'parcel_problem']]);
  });
  it('AC3: Vijay Kumar\'s problem on MO-2026-118 is a card with his text and no action', async () => {
    const s = await newParcelShop(h);
    const vijay = await addVijay(h, s.shop);
    await addJob(h.pool, s.shop, 'MO-2026-118', vijay.karigarId);
    const text = `${LOOSE}. I need a replacement before I can finish.`;
    const problem = await raise(h, vijay.session, 'job', 'MO-2026-118', text);
    expect(problem.status, JSON.stringify(problem.body)).toBe(200);
    expect(await cardsOf(h, s.staff)).toEqual([
      {
        key: problem.body.id,
        kind: 'job_problem',
        tone: 'stop',
        title: 'Vijay Kumar stopped job MO-2026-118',
        detail: `${text} Only the owner can start it again.`,
        action: null,
      },
    ]);
  });
  it('AC4: Deepak Rao\'s problem on TAG-9012 opens the piece on stock', async () => {
    const s = await newParcelShop(h);
    await stockPiece(h, s.shop, 'TAG-9012');
    const deepak = await addStaff(h, s);
    const problem = await raise(h, deepak.session, 'piece', 'TAG-9012', HALLMARK);
    expect(problem.status, JSON.stringify(problem.body)).toBe(200);
    expect(await cardsOf(h, s.staff)).toEqual([
      {
        key: problem.body.id,
        kind: 'piece_problem',
        tone: 'stop',
        title: 'Deepak Rao stopped piece TAG-9012',
        detail: `${HALLMARK} Only the owner can start it again.`,
        action: { label: 'Open piece', route: 'stock', params: { pieceId: 'TAG-9012' } },
      },
    ]);
  });
  it('AC5: once the owner has resolved the parcel or cleared the problem, no card is returned', async () => {
    const s = await newParcelShop(h);
    await stoppedParcel(h, s);
    await stockPiece(h, s.shop, 'TAG-9012');
    const problem = await raise(h, s.staff, 'piece', 'TAG-9012', HALLMARK);
    expect(await cardsOf(h, s.staff)).toHaveLength(2);
    await h.pool.query(`update parcels set resolution = 'sent_back' where shop_id = $1 and code = 'BATCH-2026-044'`, [s.shop.shopId]);
    expect((await cardsOf(h, s.staff)).map((c) => c.kind)).toEqual(['piece_problem']);
    expect((await clear(h, s.owner, problem.body.id as string)).status).toBe(200);
    expect(await cardsOf(h, s.staff)).toEqual([]);
  });
});
