/**
 * EP-32-S7: Read Went through today: parcels released today (Asia/Kolkata) with no loss, their
 * pieces and pure gold, pieces out today and wishes sent today. The clock is 15:30 on 21 November
 * in Kolkata (SERVER_NOW), so "today" began at 18:30 UTC on 20 November.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import type { Harness } from '../support/api-harness.js';
import {
  addInStock,
  addReleasedWithPieces,
  addSentWishes,
  addStockOut,
  FORBIDDEN_KEY,
  keysOf,
  newDecisionsShop,
  queueOf,
  startDecisionsHarness,
} from './decisions-test-helpers.js';

describeDb('EP-32-S7 what went through without the owner today', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startDecisionsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  const read = (s: Awaited<ReturnType<typeof newDecisionsShop>>) => h.call('readWentThroughToday', {}, { session: s.owner });
  // 10:15 on 21 November in Kolkata.
  const AT_1015 = new Date('2026-11-21T04:45:00Z');

  it('AC1: a parcel Rajesh released at 10:15 is in this block and in no card of the queue', async () => {
    const s = await newDecisionsShop(h);
    await addReleasedWithPieces(h, s, 'BATCH-2026-046', AT_1015, { pieces: 4, netUnits: 1_600_000 });
    const res = await read(s);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, date: '2026-11-21', parcels: { count: 1, codes: ['BATCH-2026-046'] } });
    expect(await queueOf(h, s)).toMatchObject({ cards: [], total: 0 });
  });

  it('AC2: 3 parcels with 35 pieces and 12840000 units of pure gold are counted, with codes oldest release first', async () => {
    const s = await newDecisionsShop(h);
    await addReleasedWithPieces(h, s, 'BATCH-2026-011', new Date('2026-11-21T04:45:00Z'), { pieces: 12, netUnits: 4_280_000 });
    await addReleasedWithPieces(h, s, 'BATCH-2026-012', new Date('2026-11-21T04:15:00Z'), { pieces: 12, netUnits: 4_280_000 });
    await addReleasedWithPieces(h, s, 'BATCH-2026-013', new Date('2026-11-21T05:15:00Z'), { pieces: 11, netUnits: 4_280_000 });
    const res = await read(s);
    expect(res.body.parcels).toEqual({
      count: 3,
      pieceCount: 35,
      pureGoldG: '1284.0000',
      codes: ['BATCH-2026-012', 'BATCH-2026-011', 'BATCH-2026-013'],
    });
  });

  it('AC2: scrapped pieces of a released parcel are not counted', async () => {
    const s = await newDecisionsShop(h);
    const id = await addReleasedWithPieces(h, s, 'BATCH-2026-014', AT_1015, { pieces: 3, netUnits: 300_000 });
    await h.pool.query(`update pieces set status = 'scrapped' where parcel_id = $1 and tag_no like '%R3'`, [id]);
    expect((await read(s)).body.parcels).toMatchObject({ count: 1, pieceCount: 2, pureGoldG: '20.0000' });
  });

  it('AC3: 11 pieces stocked out since midnight read 11 and 0 wishes; with 4 wishes sent today the count is 4', async () => {
    const s = await newDecisionsShop(h);
    const ids: string[] = [];
    for (let i = 1; i <= 11; i++) ids.push(await addInStock(h, s, `TAG-70${String(i).padStart(2, '0')}`, { grossUnits: 100_000, stoneUnits: 0 }));
    await addStockOut(h, s, 'SO-1', ids.slice(0, 6), new Date('2026-11-21T03:00:00Z'));
    await addStockOut(h, s, 'SO-2', ids.slice(6), new Date('2026-11-20T18:45:00Z'));
    const before = await read(s);
    expect(before.body).toMatchObject({ piecesOut: 11, piecesOutGoldG: '110.0000', wishesSent: 0 });
    await addSentWishes(h, s, 4, new Date('2026-11-21T03:30:00Z'));
    expect((await read(s)).body).toMatchObject({ piecesOut: 11, wishesSent: 4 });
  });

  it('AC3: a sale before midnight in Kolkata and a wish sent yesterday are not counted', async () => {
    const s = await newDecisionsShop(h);
    const piece = await addInStock(h, s, 'TAG-7100', { grossUnits: 100_000, stoneUnits: 0 });
    await addStockOut(h, s, 'SO-1', [piece], new Date('2026-11-20T18:15:00Z'));
    await addSentWishes(h, s, 2, new Date('2026-11-20T18:00:00Z'));
    expect((await read(s)).body).toMatchObject({ piecesOut: 0, piecesOutGoldG: '0.0000', wishesSent: 0 });
  });

  it('AC4: a parcel released yesterday at 23:50 and one released today with an accepted loss are not counted', async () => {
    const s = await newDecisionsShop(h);
    // 23:50 on 20 November in Kolkata is 18:20 UTC.
    await addReleasedWithPieces(h, s, 'BATCH-2026-021', new Date('2026-11-20T18:20:00Z'), { pieces: 2, netUnits: 200_000 });
    await addReleasedWithPieces(h, s, 'BATCH-2026-022', AT_1015, { pieces: 2, netUnits: 200_000, resolution: 'loss_accepted' });
    await addReleasedWithPieces(h, s, 'BATCH-2026-023', new Date('2026-11-20T18:31:00Z'), { pieces: 1, netUnits: 100_000 });
    expect((await read(s)).body.parcels).toEqual({ count: 1, pieceCount: 1, pureGoldG: '10.0000', codes: ['BATCH-2026-023'] });
  });

  it('a day with nothing answers zeros and no code', async () => {
    const s = await newDecisionsShop(h);
    expect((await read(s)).body).toEqual({
      ok: true,
      date: '2026-11-21',
      parcels: { count: 0, pieceCount: 0, pureGoldG: '0.0000', codes: [] },
      piecesOut: 0,
      piecesOutGoldG: '0.0000',
      wishesSent: 0,
    });
  });

  it('is scoped to the shop and carries no money field or button', async () => {
    const mine = await newDecisionsShop(h);
    const other = await newDecisionsShop(h, 'Another shop');
    await addReleasedWithPieces(h, other, 'BATCH-2026-030', AT_1015, { pieces: 1, netUnits: 100_000 });
    const res = await read(mine);
    expect(res.body.parcels).toMatchObject({ count: 0 });
    expect(keysOf(res.body).filter((k) => FORBIDDEN_KEY.test(k) || k === 'action' || k === 'actions')).toEqual([]);
  });
});
