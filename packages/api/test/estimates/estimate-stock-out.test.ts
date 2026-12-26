/**
 * The finance sale of an estimate: stockOut with an estimateId bills exactly the estimate's pieces,
 * marks the estimate sold with the stock-out and refuses everything else.
 */
import { ESTIMATE_MESSAGES, TEAM_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { pieceRow } from '../stock/stock-test-helpers.js';
import { SALE } from '../stock/stock-out-test-helpers.js';
import {
  addEstimatePiece,
  approveAs,
  type EstimateHarness,
  estimateAudit,
  makeEstimate,
  readSheet,
  refusedWith,
  startEstimateHarness,
} from './estimate-test-helpers.js';

describeDb('estimate sale (stockOut with estimateId)', () => {
  let h: EstimateHarness;
  let seq = 0;
  beforeAll(async () => {
    h = await startEstimateHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const sell = (tagNos: string[], estimateId: string, extra: Record<string, unknown> = {}, session = h.session) =>
    h.call('stockOut', { tagNos, ...SALE, estimateId, ...extra }, { session });
  const approved = async (count = 2): Promise<{ id: string; tags: string[] }> => {
    const tags: string[] = [];
    for (let i = 0; i < count; i++) {
      const tagNo = `TAG-S${++seq}`;
      await addEstimatePiece(h, { tagNo });
      tags.push(tagNo);
    }
    const id = (await makeEstimate(h, tags)).body.id as string;
    expect((await approveAs(h, id)).status).toBe(200);
    return { id, tags };
  };
  const stockOutCount = async () => Number((await h.pool.query('select count(*) from stock_outs where shop_id = $1', [h.shop.shopId])).rows[0].count);

  it('an approved estimate is sold by finance: pieces billed, estimate sold with the stock-out, history and audit written', async () => {
    const { id, tags } = await approved();
    const res = await sell([...tags].reverse(), id);
    expect(res).toEqual({ status: 200, body: { ok: true, id: 'SO-001' } });
    for (const tag of tags) expect((await pieceRow(h, tag)).status).toBe('billed');
    const sheet = await readSheet(h, id);
    expect(sheet).toMatchObject({ status: 'sold', stockOut: { id: 'SO-001', invoiceNo: SALE.invoiceNo }, approval: { code: expect.stringMatching(/^EA-2026-/) } });
    const { rows } = await h.pool.query<{ customer_code: string; sold_at: Date | null }>(
      `select c.code as customer_code, e.sold_at from estimates e join stock_outs s on s.id = e.stock_out_id join customers c on c.id = s.customer_id where e.code = $1`,
      [id],
    );
    expect(rows[0]).toEqual({ customer_code: h.ravi.code, sold_at: expect.any(Date) });
    const history = await h.pool.query<{ tag_no: string }>('select tag_no from customer_history where customer_id = $1 order by position', [h.ravi.id]);
    expect(history.rows.map((r) => r.tag_no).sort()).toEqual([...tags].sort());
    const sold = await estimateAudit(h, 'estimate_sold');
    expect(sold).toEqual([
      expect.objectContaining({ entity_type: 'estimate', entity_id: id, reference: 'SO-001', before_value: { status: 'approved' }, after_value: { status: 'sold', stockOutId: 'SO-001' } }),
    ]);
    const read = await h.asOwner('readStockOut', { stockOutId: 'SO-001' });
    expect(read.body.stockOut).toMatchObject({ estimateId: id, customerId: h.ravi.code, pieceCount: 2 });
  });

  it('a second sale of the same estimate is refused and writes nothing', async () => {
    const { id, tags } = await approved(1);
    expect((await sell(tags, id)).status).toBe(200);
    const before = await stockOutCount();
    expect(await sell(tags, id)).toEqual(refusedWith(ESTIMATE_MESSAGES.alreadySold(id)));
    expect(await stockOutCount()).toBe(before);
  });

  it('a pending estimate is refused', async () => {
    const tagNo = `TAG-S${++seq}`;
    await addEstimatePiece(h, { tagNo });
    const id = (await makeEstimate(h, [tagNo])).body.id as string;
    const before = await stockOutCount();
    expect(await sell([tagNo], id)).toEqual(refusedWith(ESTIMATE_MESSAGES.notApproved(id)));
    expect((await pieceRow(h, tagNo)).status).toBe('in_stock');
    expect(await stockOutCount()).toBe(before);
  });

  it('tags that are not exactly the estimate pieces are refused: one missing, one extra', async () => {
    const { id, tags } = await approved(2);
    const extra = `TAG-S${++seq}`;
    await addEstimatePiece(h, { tagNo: extra });
    const before = await stockOutCount();
    expect(await sell([tags[0]], id)).toEqual(refusedWith(ESTIMATE_MESSAGES.mustSellAll(id)));
    expect(await sell([...tags, extra], id)).toEqual(refusedWith(ESTIMATE_MESSAGES.mustSellAll(id)));
    expect(await sell([extra, tags[0]], id)).toEqual(refusedWith(ESTIMATE_MESSAGES.mustSellAll(id)));
    expect(await stockOutCount()).toBe(before);
    for (const tag of [...tags, extra]) expect((await pieceRow(h, tag)).status).toBe('in_stock');
    expect((await readSheet(h, id)).status).toBe('approved');
  });

  it('a piece that left stock after the estimate was made refuses the sale and the estimate stays approved', async () => {
    const { id, tags } = await approved(2);
    await h.pool.query(`update pieces set status = 'with_owner' where shop_id = $1 and tag_no = $2`, [h.shop.shopId, tags[1]]);
    const before = await stockOutCount();
    expect(await sell(tags, id)).toEqual(refusedWith(`${tags[1]} is not in stock.`));
    expect(await stockOutCount()).toBe(before);
    expect((await readSheet(h, id)).status).toBe('approved');
  });

  it('only finance staff and the owner sell: sales-only staff and a karigar are refused', async () => {
    const { id, tags } = await approved(1);
    expect(await sell(tags, id, {}, h.salesOnly.session)).toEqual(refusedWith(TEAM_MESSAGES.stockOutFinance));
    expect((await sell(tags, id, {}, h.karigar)).status).toBe(403);
    expect((await readSheet(h, id)).status).toBe('approved');
    expect((await sell(tags, id, {}, h.financeOnly.session)).status).toBe(200);
    const second = await approved(1);
    expect((await sell(second.tags, second.id, {}, h.owner)).status).toBe(200);
  });

  it('an estimate sale cannot also be for a lead or a memo, and it goes to the estimate customer', async () => {
    const { id, tags } = await approved(1);
    expect(await sell(tags, id, { leadId: 'LD-2026-001' })).toEqual(refusedWith(ESTIMATE_MESSAGES.estimateAndLead));
    expect(await sell(tags, id, { approvalId: 'APR-2026-001' })).toEqual(refusedWith(ESTIMATE_MESSAGES.estimateAndMemo));
    expect(await sell(tags, id, { customerId: h.meena.code })).toEqual(refusedWith(ESTIMATE_MESSAGES.wrongCustomer));
    expect((await sell(tags, id, { customerId: h.ravi.code })).status).toBe(200);
  });

  it('an unknown estimate is not found', async () => {
    const tagNo = `TAG-S${++seq}`;
    await addEstimatePiece(h, { tagNo });
    expect((await sell([tagNo], 'EST-2026-999')).status).toBe(404);
  });

  it('a stock-out without an estimate still works, and readStockOut has no estimate for it', async () => {
    const tagNo = `TAG-S${++seq}`;
    await addEstimatePiece(h, { tagNo });
    const res = await h.call('stockOut', { tagNos: [tagNo], ...SALE }, { session: h.session });
    expect(res.status).toBe(200);
    expect((await h.asOwner('readStockOut', { stockOutId: res.body.id as string })).body.stockOut).toMatchObject({ estimateId: null });
  });
});
