/**
 * The sets page: each set carries the sum of its pieces' weights, a piece names its product, and
 * listSets filters by set type, by text (set name or code, type name, a piece's tag or name) and by the
 * set's total pure gold. Weights are integer units summed in the database, shown as four-decimal grams.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { seedPiece } from '../stock/stock-test-helpers.js';
import { makeSet, type SetsHarness, startSetsHarness } from './set-test-helpers.js';

describeDb('Sets page filters and totals', () => {
  let h: SetsHarness;
  let bridal: string;
  let festival: string;
  let small: string;
  beforeAll(async () => {
    h = await startSetsHarness();
    // Every seeded piece weighs 48.6500 g, 7.0600 g of it stones: 41.5900 g pure gold.
    const fill = async (code: string, tags: string[], pieceWeights: Record<string, [number, number]> = {}) => {
      for (const tag of tags) {
        await seedPiece(h, tag);
        const [gross, stone] = pieceWeights[tag] ?? [486_500, 70_600];
        await h.pool.query('update pieces set gross_units = $3, stone_units = $4 where shop_id = $1 and tag_no = $2', [h.shop.shopId, tag, gross, stone]);
        await h.call('addPieceToSet', { setId: code, tagNo: tag }, { session: h.session });
      }
    };
    bridal = await makeSet(h, 'Meena bridal', 'SET-T-001');
    await fill(bridal, ['TAG-ST-F101', 'TAG-ST-F102', 'TAG-ST-F103'], { 'TAG-ST-F103': [100_000, 0] });
    festival = await makeSet(h, 'Diwali haram', 'SET-T-002');
    await fill(festival, ['TAG-ST-F201']);
    small = await makeSet(h, 'Gold coins', 'SET-T-001');
    await fill(small, ['TAG-ST-F301'], { 'TAG-ST-F301': [20_000, 0] });
    await h.pool.query(`update pieces set kind = 'Haram' where shop_id = $1 and tag_no in ('TAG-ST-F101', 'TAG-ST-F201')`, [h.shop.shopId]);
  });
  afterAll(async () => {
    await h?.close();
  });
  const list = async (input: Record<string, unknown> = {}) =>
    ((await h.call('listSets', input, { session: h.session })).body.items as Array<{ id: string; grossG: string; pureGoldG: string; pieceCount: number }>);
  const ids = async (input: Record<string, unknown>) => (await list(input)).map((s) => s.id).sort();

  it('each set carries the sum of its pieces\' weights, gross and pure gold, from integer units', async () => {
    const sets = await list();
    const of = (id: string) => sets.find((s) => s.id === id);
    // 48.65 + 48.65 + 10.0 on the scale; 41.59 + 41.59 + 10.0 pure.
    expect(of(bridal)).toMatchObject({ pieceCount: 3, grossG: '107.3000', pureGoldG: '93.1800' });
    expect(of(festival)).toMatchObject({ pieceCount: 1, grossG: '48.6500', pureGoldG: '41.5900' });
    expect(of(small)).toMatchObject({ grossG: '2.0000', pureGoldG: '2.0000' });
  });
  it('readSet gives each piece its product, gross weight and pure gold', async () => {
    const set = (await h.call('readSet', { setId: bridal }, { session: h.session })).body.set as { members: Array<Record<string, unknown>> };
    expect(set.members.map((m) => [m.tagNo, m.product, m.grossG, m.pureGoldG])).toEqual([
      ['TAG-ST-F101', 'Haram', '48.6500', '41.5900'],
      ['TAG-ST-F102', null, '48.6500', '41.5900'],
      ['TAG-ST-F103', null, '10.0000', '10.0000'],
    ]);
  });
  it('filters by set type', async () => {
    expect(await ids({ setTypeId: 'SET-T-002' })).toEqual([festival]);
    expect(await ids({ setTypeId: 'SET-T-001' })).toEqual([bridal, small].sort());
    expect(await ids({ setTypeId: 'SET-T-099' })).toEqual([]);
    expect(await h.call('listSets', { setTypeId: 'Bridal' }, { session: h.session })).toMatchObject({ status: 400, body: { code: 'validation', field: 'setTypeId' } });
  });
  it('filters to the sets that hold a piece of one product (a category)', async () => {
    const cat = async (code: string, name: string) =>
      (await h.pool.query<{ id: string }>('insert into categories (shop_id, code, name, sort_order) values ($1, $2, $3, $4) returning id', [h.shop.shopId, code, name, Number(code.slice(-3))])).rows[0].id;
    const haram = await cat('CAT-001', 'Haram');
    const bangles = await cat('CAT-002', 'Bangles');
    await h.pool.query('update pieces set category_id = $2 where shop_id = $1 and tag_no in ($3, $4)', [h.shop.shopId, haram, 'TAG-ST-F102', 'TAG-ST-F201']);
    await h.pool.query('update pieces set category_id = $2 where shop_id = $1 and tag_no = $3', [h.shop.shopId, bangles, 'TAG-ST-F301']);
    expect(await ids({ categoryId: 'CAT-001' })).toEqual([bridal, festival].sort());
    expect(await ids({ categoryId: 'CAT-002' })).toEqual([small]);
    expect(await ids({ categoryId: 'CAT-001', setTypeId: 'SET-T-002' })).toEqual([festival]);
    expect(await ids({ categoryId: 'CAT-099' })).toEqual([]);
    expect(await h.call('listSets', { categoryId: 'Haram' }, { session: h.session })).toMatchObject({ status: 400, body: { code: 'validation', field: 'categoryId' } });
    // The product a piece shows is its category name, ahead of the old free-text kind.
    const set = (await h.call('readSet', { setId: bridal }, { session: h.session })).body.set as { members: Array<{ tagNo: string; product: string | null }> };
    expect(set.members.find((m) => m.tagNo === 'TAG-ST-F102')?.product).toBe('Haram');
  });
  it('searches the set name or code, the type name, and the tag or name of a piece', async () => {
    expect(await ids({ q: 'bridal' })).toEqual([bridal, small].sort());
    expect(await ids({ q: 'festival' })).toEqual([festival]);
    expect(await ids({ q: 'DIWALI' })).toEqual([festival]);
    expect(await ids({ q: bridal.toLowerCase() })).toEqual([bridal]);
    expect(await ids({ q: 'F103' })).toEqual([bridal]);
    expect(await ids({ q: 'tag-st-f301' })).toEqual([small]);
    expect(await ids({ q: 'Test piece' })).toEqual([bridal, festival, small].sort());
    expect(await ids({ q: 'no such thing' })).toEqual([]);
    // Wildcards are taken literally.
    expect(await ids({ q: '%' })).toEqual([]);
  });
  it('filters by the set\'s total pure gold, from and up to, in grams', async () => {
    expect(await ids({ minPureG: '50' })).toEqual([bridal]);
    expect(await ids({ maxPureG: '41.5900' })).toEqual([festival, small].sort());
    expect(await ids({ minPureG: '2.0001', maxPureG: '41.5900' })).toEqual([festival]);
    expect(await ids({ minPureG: '93.1800', maxPureG: '93.1800' })).toEqual([bridal]);
    expect(await h.call('listSets', { minPureG: '1.00001' }, { session: h.session })).toMatchObject({ status: 400, body: { code: 'validation' } });
    expect(await h.call('listSets', { minPureG: '-1' }, { session: h.session })).toMatchObject({ status: 400, body: { code: 'validation' } });
  });
  it('the filters work together and with the status', async () => {
    expect(await ids({ setTypeId: 'SET-T-001', q: 'coins' })).toEqual([small]);
    expect(await ids({ setTypeId: 'SET-T-001', minPureG: '50' })).toEqual([bridal]);
    expect(await ids({ status: 'sold', q: 'bridal' })).toEqual([]);
  });
  it('a set with no pieces totals 0.0000 g', async () => {
    const empty = await makeSet(h, 'Nothing yet');
    expect((await list()).find((x) => x.id === empty)).toMatchObject({ pieceCount: 0, grossG: '0.0000', pureGoldG: '0.0000' });
  });
});
