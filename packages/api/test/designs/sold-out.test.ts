/** Sold out and asked-for counts (EP-15-S11), computed on read; asks are counted by picking (G3). */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { insertScoped } from '../../src/db/shop-context.js';
import { describeDb } from '../db/db-test-helpers.js';
import { addDesign, addDesignPiece, type DesignHarness, startDesignHarness } from './design-test-helpers.js';
describeDb('design counts and sold out (EP-15-S11)', () => {
  let h: DesignHarness;
  let peacock: string;
  beforeAll(async () => {
    h = await startDesignHarness();
    peacock = await addDesign(h, { code: 'DS-001', name: 'Peacock Ruby Pendant' });
    await addDesignPiece(h, { tagNo: 'TAG-7914', status: 'billed', designId: peacock });
  });
  afterAll(async () => {
    await h?.close();
  });
  const read = (designId: string, session = h.session) => h.call('readDesign', { designId }, { session });
  const soldOutCount = async () => (await h.call('countSoldOutDesigns', {}, { session: h.session })).body.count;
  it('AC1: one billed piece and none in stock: in stock 0, billed 1, sold out', async () => {
    const res = await read('DS-001');
    expect(res.status).toBe(200);
    expect(res.body.design).toMatchObject({ inStock: 0, billed: 1, soldOut: true, askedCount: 0, firstAskedAt: null });
  });
  it('AC2: a piece of the design released into stock makes it not sold out', async () => {
    const id = await addDesignPiece(h, { tagNo: 'TAG-9201', status: 'draft', designId: peacock });
    expect((await read('DS-001')).body.design).toMatchObject({ inStock: 0, soldOut: true });
    await h.pool.query(`update pieces set status = 'in_stock', in_stock_at = now() where id = $1`, [id]);
    expect((await read('DS-001')).body.design).toMatchObject({ inStock: 1, billed: 1, soldOut: false });
    await h.pool.query(`update pieces set status = 'billed' where id = $1`, [id]);
  });
  it('AC5: a design with no pieces, or only pieces never in stock, is not sold out', async () => {
    await addDesign(h, { code: 'DS-002', name: 'Kasu Mala' });
    expect((await read('DS-002')).body.design).toMatchObject({ inStock: 0, billed: 0, soldOut: false });
    const draftOnly = await addDesign(h, { code: 'DS-003', name: 'Jadau Emerald Ring' });
    await addDesignPiece(h, { tagNo: 'TAG-9202', status: 'draft', designId: draftOnly });
    expect((await read('DS-003')).body.design).toMatchObject({ soldOut: false });
  });
  it('AC3: nine designs with no piece in stock count as 9; retired designs and designs with stock do not count', async () => {
    for (let n = 10; n < 18; n += 1) {
      const id = await addDesign(h, { code: `DS-0${n}`, name: `Sold design ${n}` });
      await addDesignPiece(h, { tagNo: `TAG-93${n}`, status: n % 2 === 0 ? 'billed' : 'scrapped', designId: id });
    }
    const inStock = await addDesign(h, { code: 'DS-020', name: 'Antique Jhumka' });
    await addDesignPiece(h, { tagNo: 'TAG-9400', status: 'in_stock', designId: inStock });
    const retired = await addDesign(h, { code: 'DS-021', name: 'Old design', status: 'retired' });
    await addDesignPiece(h, { tagNo: 'TAG-9401', status: 'billed', designId: retired });
    expect(await soldOutCount()).toBe(9);
  });
  it('AC4: lead items that point at the design give "asked for" and since when', async () => {
    const lead = async (code: string, arrivedAt: string, designs: Array<string | null>) => {
      const row = await insertScoped<{ id: string }>(h.pool, h.shop, 'leads', { code, source: 'counter', arrived_at: new Date(arrivedAt) });
      for (const [position, designId] of designs.entries()) {
        await insertScoped(h.pool, h.shop, 'lead_items', { lead_id: row.id, position, design_id: designId, name: 'Pendant' });
      }
    };
    await lead('LD-2026-101', '2026-07-04T05:00:00Z', [peacock]);
    await lead('LD-2026-150', '2026-08-12T05:00:00Z', [peacock, null]);
    await lead('LD-2026-190', '2026-10-01T05:00:00Z', [peacock, peacock]);
    expect((await read('DS-001')).body.design).toMatchObject({ askedCount: 4, firstAskedAt: '2026-07-04T05:00:00.000Z' });
  });
  it('lists designs by name and style, for suggesting the design of a piece', async () => {
    const list = (body: Record<string, unknown>) => h.call('listDesigns', body, { session: h.owner });
    const found = await list({ name: 'peacock ruby', styleId: 'STY-005' });
    expect(found.status).toBe(200);
    expect((found.body.items as Array<{ id: string }>).map((d) => d.id)).toEqual(['DS-001']);
    expect((await list({ name: 'peacock', styleId: 'STY-002' })).body.items).toEqual([]);
    const first = await list({ pageSize: 2 });
    expect((first.body.items as Array<{ id: string }>).map((d) => d.id)).toEqual(['DS-001', 'DS-002']);
    const second = await list({ pageSize: 2, cursor: first.body.nextCursor });
    expect((second.body.items as Array<{ id: string }>).map((d) => d.id)).toEqual(['DS-003', 'DS-010']);
  });
  it('AC6: a karigar is refused Read Design, List Designs and the sold-out count', async () => {
    const forbidden = { status: 403, body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' } };
    expect(await read('DS-001', h.karigarSession)).toEqual(forbidden);
    expect(await h.call('listDesigns', {}, { session: h.karigarSession })).toEqual(forbidden);
    expect(await h.call('countSoldOutDesigns', {}, { session: h.karigarSession })).toEqual(forbidden);
  });
  it('an unknown design is not_found', async () => {
    expect((await read('DS-404')).body.code).toBe('not_found');
  });
});
