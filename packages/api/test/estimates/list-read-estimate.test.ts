/**
 * List Estimates and Read Estimate: newest first with a keyset page, the status and customer filters,
 * the sheet as stored, and who may read.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { addEstimatePiece, approveAs, type EstimateHarness, makeEstimate, startEstimateHarness } from './estimate-test-helpers.js';

describeDb('listEstimates and readEstimate', () => {
  let h: EstimateHarness;
  const ids: string[] = [];
  beforeAll(async () => {
    h = await startEstimateHarness();
    for (const [i, tagNo] of ['TAG-L1', 'TAG-L2', 'TAG-L3'].entries()) {
      await addEstimatePiece(h, { tagNo, huid: i === 0 ? 'HUID-L1' : null });
    }
    ids.push((await makeEstimate(h, ['TAG-L1'])).body.id as string);
    ids.push((await makeEstimate(h, ['TAG-L2', 'TAG-L3'])).body.id as string);
    ids.push((await h.call('createEstimate', { customerId: h.meena.code, tagNos: ['TAG-L3'] }, { session: h.session })).body.id as string);
    // The test clock is fixed, so give each estimate its own made-at time to order by.
    for (const [i, id] of ids.entries()) {
      await h.pool.query('update estimates set created_at = $3 where shop_id = $1 and code = $2', [h.shop.shopId, id, new Date(SERVER_NOW.getTime() + i * 60_000)]);
    }
    await approveAs(h, ids[1]);
  });
  afterAll(async () => {
    await h?.close();
  });

  it('lists newest first with the maker, the customer, the piece count and the fine gold total', async () => {
    const res = await h.asOwner('listEstimates', {});
    expect(res.status).toBe(200);
    const items = res.body.items as Array<Record<string, unknown>>;
    expect(items.map((i) => i.id)).toEqual([ids[2], ids[1], ids[0]]);
    expect(items[1]).toMatchObject({
      status: 'approved',
      customer: { id: h.ravi.code, name: 'Ravi Jewellers' },
      createdByName: 'Rajesh Verma',
      pieceCount: 2,
      fineGold: '140.2236',
      stockOutId: null,
    });
    expect(res.body.nextCursor).toBeNull();
  });

  it('pages with a cursor and filters by status and customer', async () => {
    const first = await h.asOwner('listEstimates', { pageSize: 2 });
    expect((first.body.items as Array<{ id: string }>).map((i) => i.id)).toEqual([ids[2], ids[1]]);
    expect(typeof first.body.nextCursor).toBe('string');
    const second = await h.asOwner('listEstimates', { pageSize: 2, cursor: first.body.nextCursor });
    expect((second.body.items as Array<{ id: string }>).map((i) => i.id)).toEqual([ids[0]]);
    expect(second.body.nextCursor).toBeNull();
    expect(((await h.asOwner('listEstimates', { status: 'approved' })).body.items as Array<{ id: string }>).map((i) => i.id)).toEqual([ids[1]]);
    expect(((await h.asOwner('listEstimates', { customerId: h.meena.code })).body.items as Array<{ id: string }>).map((i) => i.id)).toEqual([ids[2]]);
    expect((await h.asOwner('listEstimates', { cursor: 'nonsense' })).status).toBe(400);
    // validation: an unknown status is refused
    expect((await h.asOwner('listEstimates', { status: 'rejected' })).status).toBe(400);
  });

  it('reads one sheet with its lines and totals, and staff read it too', async () => {
    const res = await h.call('readEstimate', { estimateId: ids[1] }, { session: h.salesOnly.session });
    expect(res.status).toBe(200);
    const sheet = res.body.estimate as { status: string; approval: { code: string; by: string }; lines: unknown[]; totals: Record<string, unknown> };
    expect(sheet).toMatchObject({ status: 'approved', approval: { code: 'EA-2026-001', by: 'Deepak Rao' } });
    expect(sheet.lines).toHaveLength(2);
    expect(sheet.totals).toMatchObject({ count: 2, grossG: '141.6400', netG: '141.6400', fineGold: '140.2236', hallmarkPieces: 0, hallmarkCharge: '0.00' });
    const first = (await h.asOwner('readEstimate', { estimateId: ids[0] })).body.estimate as { totals: Record<string, unknown> };
    expect(first.totals).toMatchObject({ hallmarkPieces: 1, hallmarkCharge: '25.00' });
  });

  it('a karigar is refused and an unknown estimate is not found', async () => {
    expect((await h.call('listEstimates', {}, { session: h.karigar })).status).toBe(403);
    expect((await h.call('readEstimate', { estimateId: ids[0] }, { session: h.karigar })).status).toBe(403);
    expect((await h.asOwner('readEstimate', { estimateId: 'EST-2026-999' })).status).toBe(404);
  });
});
