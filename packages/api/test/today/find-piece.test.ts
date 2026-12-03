/**
 * EP-31-S10: Find piece by term: the exact tag (any case), then the exact HUID, then the first
 * piece whose name contains the term, over every status; null when nothing matches.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { newParcelShop, type ParcelShop } from '../parcels/parcel-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
describeDb('EP-31-S10 search a piece by tag, HUID or name', () => {
  let h: Harness;
  let s: ParcelShop;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
    s = await newParcelShop(h);
    const add = (tag: string, name: string, status: string, huid: string | null, gross = 486_500, stone = 70_600) =>
      h.pool.query(
        `insert into pieces (shop_id, location_id, tag_no, name, status, prev_status, huid, gross_units, stone_units, sold_at)
         values ($1, $2, $3, $4, $5, case when $5 = 'stopped' then 'in_stock' end, $6, $7, $8, case when $5 = 'billed' then $9::timestamptz end)`,
        [s.shop.shopId, s.shop.locationId, tag, name, status, huid, gross, stone, '2026-11-01T05:00:00Z'],
      );
    await add('TAG-8841', 'Antique Kundan Choker', 'in_stock', null);
    await add('TAG-8842', 'Polki Kundan Kada', 'in_stock', 'AB12CD', 400_000, 30_000);
    await add('TAG-8843', 'Kundan Bridal Set', 'billed', null);
    await add('TAG-8850', 'Plain 100% pure gold bangle', 'scrapped', 'xy99zz', 123_457, 1);
    await add('TAG-8851', 'Chain', 'in_stock', 'KUNDAN');
  });
  afterAll(async () => {
    await h?.close();
  });
  const find = async (term: string, session = s.staff) => {
    const res = await h.call('findPieceByTerm', { term }, { session });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return (res.body as { piece: Record<string, unknown> | null }).piece;
  };
  it('AC1: "TAG-8841" and "tag-8841" find Antique Kundan Choker, with weights in grams', async () => {
    const expected = {
      tagNo: 'TAG-8841',
      name: 'Antique Kundan Choker',
      status: 'in_stock',
      grossG: '48.6500',
      stoneG: '7.0600',
      pureGoldG: '41.5900',
    };
    expect(await find('TAG-8841')).toEqual(expected);
    expect(await find('tag-8841')).toEqual(expected);
    expect(await find('  tag-8841  ')).toEqual(expected);
  });
  it('AC2: the HUID finds its piece, in any case', async () => {
    expect(await find('AB12CD')).toMatchObject({ tagNo: 'TAG-8842' });
    expect(await find('ab12cd')).toMatchObject({ tagNo: 'TAG-8842' });
  });
  it('AC3: with no exact match, "kundan" finds the first piece by tag whose name contains it; the exact HUID "KUNDAN" wins over names', async () => {
    expect(await find('kundan')).toMatchObject({ tagNo: 'TAG-8851' });
    expect(await find('kundan b')).toMatchObject({ tagNo: 'TAG-8843' });
    expect(await find('Kundan Kada')).toMatchObject({ tagNo: 'TAG-8842' });
  });
  it('rule: every status is searched, so a billed or scrapped piece is found', async () => {
    expect(await find('TAG-8843')).toMatchObject({ tagNo: 'TAG-8843', status: 'billed' });
    expect(await find('xy99zz')).toMatchObject({ tagNo: 'TAG-8850', status: 'scrapped', pureGoldG: '12.3456' });
  });
  it('rule: wildcards in the term are taken literally', async () => {
    expect(await find('100%')).toMatchObject({ tagNo: 'TAG-8850' });
    expect(await find('%')).toMatchObject({ tagNo: 'TAG-8850' });
    expect(await find('_')).toBeNull();
  });
  it('AC4: nothing matches "zzz": the answer is a null piece', async () => {
    expect(await find('zzz')).toBeNull();
  });
  it('rule: an empty or over-long term is refused as a validation error; a karigar is refused', async () => {
    for (const term of ['', '   ', 'x'.repeat(65)]) {
      const res = await h.call('findPieceByTerm', { term }, { session: s.staff });
      expect(res.status, JSON.stringify(term)).toBe(400);
      expect(res.body).toMatchObject({ code: 'validation', field: 'term' });
    }
    const refused = await h.call('findPieceByTerm', { term: 'TAG-8841' }, { session: s.karigar });
    expect(refused.status).toBe(403);
    expect(refused.body).toEqual({ code: 'forbidden', message: 'A karigar can only work on their own jobs.' });
  });
  it('rule: the search covers the caller\'s shop only', async () => {
    const other = await newParcelShop(h, 'Other shop');
    const res = await h.call('findPieceByTerm', { term: 'TAG-8841' }, { session: other.staff });
    expect(res.body).toEqual({ ok: true, piece: null });
  });
});
