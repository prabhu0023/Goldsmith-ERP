/**
 * Sell Set through the production app: one stock-out for every piece of an open set, through the
 * existing stockOut handler; refused, naming the tags, while any piece is not in stock; a sold set stays
 * on record and cannot be changed or sold again.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addCustomer } from '../customers/customer-test-helpers.js';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { outboxOf, pieceRow, refused, seedPiece } from '../stock/stock-test-helpers.js';
import { SALE, salesCount, stockOutRows } from '../stock/stock-out-test-helpers.js';
import { auditOf, makeSet, type SetsHarness, setRow, setWith, startSetsHarness, stockOutCount } from './set-test-helpers.js';

describeDb('Sell Set', () => {
  let h: SetsHarness;
  beforeAll(async () => {
    h = await startSetsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const staff = (op: string, body: unknown) => h.call(op, body, { session: h.session });
  const sell = (setId: string, extra: Record<string, unknown> = {}) => staff('sellSet', { setId, ...SALE, ...extra });
  const leftAlone = async (code: string, tags: string[], salesBefore: number) => {
    expect(await setRow(h, code)).toMatchObject({ status: 'open', stock_out: null, tags });
    for (const tag of tags) expect((await pieceRow(h, tag)).status).not.toBe('billed');
    expect(await salesCount(h, h.userId)).toBe(salesBefore);
  };

  it('sells every piece as one stock-out, marks the set sold and keeps its pieces as the record', async () => {
    const code = await setWith(h, ['TAG-ST-S101', 'TAG-ST-S102', 'TAG-ST-S103']);
    const stockOutsBefore = await stockOutCount(h);
    const salesBefore = await salesCount(h, h.userId);
    const res = await sell(code);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, id: expect.stringMatching(/^SO-\d{3,}$/) });
    expect(await stockOutCount(h)).toBe(stockOutsBefore + 1);
    const [sale] = (await stockOutRows(h)).filter((r) => r.code === res.body.id);
    expect(sale).toMatchObject({ seller_user_id: h.userId, billing_ref: SALE.reference, invoice_no: SALE.invoiceNo, at: SERVER_NOW, tags: ['TAG-ST-S101', 'TAG-ST-S102', 'TAG-ST-S103'] });
    const ids = new Set<string | null>();
    for (const tag of ['TAG-ST-S101', 'TAG-ST-S102', 'TAG-ST-S103']) {
      const piece = await pieceRow(h, tag);
      expect(piece).toMatchObject({ status: 'billed', sold_at: SERVER_NOW });
      ids.add(piece.stock_out_id);
    }
    expect(ids.size).toBe(1);
    expect(await setRow(h, code)).toMatchObject({ status: 'sold', stock_out: res.body.id, tags: ['TAG-ST-S101', 'TAG-ST-S102', 'TAG-ST-S103'] });
    expect(await salesCount(h, h.userId)).toBe(salesBefore + 3);
    // The sale's own audit and live events are the stock-out's, and the set adds its own.
    expect((await auditOf(h, 'stock_out')).filter((e) => e.entity_id === res.body.id)).toHaveLength(1);
    const sold = (await auditOf(h, 'set_sold')).filter((e) => e.entity_id === code);
    expect(sold).toHaveLength(1);
    expect(sold[0]).toMatchObject({
      entity_type: 'piece_set',
      reference: res.body.id,
      before_value: { status: 'open' },
      after_value: { status: 'sold', stockOutId: res.body.id, tags: ['TAG-ST-S101', 'TAG-ST-S102', 'TAG-ST-S103'] },
    });
    for (const tag of ['TAG-ST-S101', 'TAG-ST-S102', 'TAG-ST-S103']) expect(await outboxOf(h, 'piece.billed', tag)).toHaveLength(1);
    expect((await outboxOf(h, 'set.changed', code)).some((e) => (e.payload as { tags: string[] }).tags.length === 3)).toBe(true);
  });
  it('a sold set stays on record as history: read, listed as sold, and each piece names it', async () => {
    const code = await setWith(h, ['TAG-ST-S201', 'TAG-ST-S202']);
    const sale = await sell(code);
    const read = await staff('readSet', { setId: code });
    expect(read.body.set).toMatchObject({
      status: 'sold',
      stockOutId: sale.body.id,
      pieceCount: 2,
      unavailableCount: 0,
      members: [
        { tagNo: 'TAG-ST-S201', status: 'billed' },
        { tagNo: 'TAG-ST-S202', status: 'billed' },
      ],
    });
    const sold = (await staff('listSets', { status: 'sold' })).body.items as Array<{ id: string }>;
    expect(sold.map((s) => s.id)).toContain(code);
    expect((await staff('readPiece', { tagNo: 'TAG-ST-S201' })).body.piece).toMatchObject({ set: { id: code, status: 'sold' }, stockOut: { id: sale.body.id } });
  });
  it('a sold set is read only and cannot be sold again', async () => {
    const code = await setWith(h, ['TAG-ST-S301']);
    await seedPiece(h, 'TAG-ST-S302');
    await sell(code);
    const count = await stockOutCount(h);
    expect(await sell(code)).toEqual(refused(`${code} is already sold.`));
    const frozen = `${code} is sold, so it cannot be changed.`;
    expect(await staff('addPieceToSet', { setId: code, tagNo: 'TAG-ST-S302' })).toEqual(refused(frozen));
    expect(await staff('removePieceFromSet', { setId: code, tagNo: 'TAG-ST-S301' })).toEqual(refused(frozen));
    expect(await staff('swapSetPiece', { setId: code, removeTagNo: 'TAG-ST-S301', addTagNo: 'TAG-ST-S302' })).toEqual(refused(frozen));
    expect(await stockOutCount(h)).toBe(count);
    expect((await setRow(h, code))?.tags).toEqual(['TAG-ST-S301']);
  });
  it('is refused while a piece is not in stock: the sentence names the tags and nothing is written', async () => {
    const code = await setWith(h, ['TAG-ST-S401', 'TAG-ST-S402', 'TAG-ST-S403']);
    await h.pool.query(`update pieces set status = 'scrapped' where shop_id = $1 and tag_no = 'TAG-ST-S403'`, [h.shop.shopId]);
    await h.pool.query(`update pieces set status = 'stopped', prev_status = 'in_stock' where shop_id = $1 and tag_no = 'TAG-ST-S401'`, [h.shop.shopId]);
    const count = await stockOutCount(h);
    const salesBefore = await salesCount(h, h.userId);
    const res = await sell(code);
    expect(res).toEqual(
      refused('Not in stock: TAG-ST-S401, TAG-ST-S403. Remove them or swap in other pieces, then sell the set again.'),
    );
    expect(await stockOutCount(h)).toBe(count);
    expect((await pieceRow(h, 'TAG-ST-S402')).status).toBe('in_stock');
    expect(await setRow(h, code)).toMatchObject({ status: 'open', stock_out: null });
    expect(await salesCount(h, h.userId)).toBe(salesBefore);
    expect((await auditOf(h, 'set_sold')).filter((e) => e.entity_id === code)).toHaveLength(0);
    // The sentence for one piece is singular.
    await h.pool.query(`update pieces set status = 'in_stock', prev_status = null where shop_id = $1 and tag_no = 'TAG-ST-S401'`, [h.shop.shopId]);
    expect(await sell(code)).toEqual(refused('Not in stock: TAG-ST-S403. Remove it or swap in another piece, then sell the set again.'));
  });
  it('a piece sold on its own while in an open set stops the sale until staff remove it', async () => {
    const code = await setWith(h, ['TAG-ST-S501', 'TAG-ST-S502']);
    expect((await staff('stockOut', { tagNos: ['TAG-ST-S502'], ...SALE })).status).toBe(200);
    const read = await staff('readSet', { setId: code });
    expect(read.body.set).toMatchObject({ status: 'open', unavailableCount: 1 });
    expect(await sell(code)).toEqual(refused('Not in stock: TAG-ST-S502. Remove it or swap in another piece, then sell the set again.'));
    expect((await staff('removePieceFromSet', { setId: code, tagNo: 'TAG-ST-S502' })).status).toBe(200);
    expect((await sell(code)).status).toBe(200);
    expect(await setRow(h, code)).toMatchObject({ status: 'sold', tags: ['TAG-ST-S501'] });
  });
  it('after the missing piece is swapped for another, the set sells', async () => {
    const code = await setWith(h, ['TAG-ST-S601', 'TAG-ST-S602']);
    await seedPiece(h, 'TAG-ST-S603');
    await h.pool.query(`update pieces set status = 'scrapped' where shop_id = $1 and tag_no = 'TAG-ST-S601'`, [h.shop.shopId]);
    expect((await sell(code)).status).toBe(422);
    expect((await staff('swapSetPiece', { setId: code, removeTagNo: 'TAG-ST-S601', addTagNo: 'TAG-ST-S603' })).status).toBe(200);
    const sale = await sell(code);
    expect(sale.status).toBe(200);
    expect(await setRow(h, code)).toMatchObject({ status: 'sold', tags: ['TAG-ST-S603', 'TAG-ST-S602'] });
    expect((await stockOutRows(h)).find((r) => r.code === sale.body.id)?.tags).toEqual(['TAG-ST-S603', 'TAG-ST-S602']);
  });
  it('an empty set is refused', async () => {
    const code = await makeSet(h);
    expect(await sell(code)).toEqual(refused(`${code} has no pieces. Add the pieces that are leaving.`));
    expect(await sell('SET-9999')).toMatchObject({ status: 404, body: { code: 'not_found' } });
  });
  it('the stockOut rules still apply: a blank reference or invoice number, a seller who is not staff, a lead that does not exist', async () => {
    const code = await setWith(h, ['TAG-ST-S701', 'TAG-ST-S702']);
    const salesBefore = await salesCount(h, h.userId);
    expect(await sell(code, { reference: '  ' })).toEqual(refused('Enter the reference number.'));
    expect(await sell(code, { invoiceNo: '' })).toEqual(refused('Enter the tax invoice number from your billing book.'));
    expect(await sell(code, { sellerId: h.karigar.id })).toEqual(refused('Pick an active staff member as the seller.'));
    expect(await sell(code, { leadId: 'LD-2026-9999' })).toMatchObject({ status: 404, body: { code: 'not_found' } });
    expect(await sell(code, { price: 100 })).toMatchObject({ status: 400, body: { code: 'validation' } });
    await leftAlone(code, ['TAG-ST-S701', 'TAG-ST-S702'], salesBefore);
  });
  it('the seller and the customer are optional: a chosen seller and a customer are kept, with the customer history', async () => {
    const code = await setWith(h, ['TAG-ST-S801', 'TAG-ST-S802']);
    const customer = await addCustomer(h, { name: 'Meera Iyer', phone: '+91 98840 21107' });
    const sale = await sell(code, { sellerId: h.deepak.id, customerId: customer.code });
    expect(sale.status).toBe(200);
    expect((await stockOutRows(h)).find((r) => r.code === sale.body.id)).toMatchObject({ seller_user_id: h.deepak.id, actor_user_id: h.userId });
    const read = await staff('readStockOut', { stockOutId: sale.body.id });
    expect(read.body.stockOut).toMatchObject({ customerId: customer.code, leadId: null });
    const history = (await h.pool.query('select tag_no from customer_history where customer_id = $1 order by position', [customer.id])).rows;
    expect(history.map((r) => r.tag_no)).toEqual(['TAG-ST-S801', 'TAG-ST-S802']);
  });
  it('two sales of the same set at once make one stock-out', async () => {
    const code = await setWith(h, ['TAG-ST-S901', 'TAG-ST-S902']);
    const count = await stockOutCount(h);
    const results = await Promise.all([sell(code), h.call('sellSet', { setId: code, ...SALE }, { session: h.deepak.session })]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 422]);
    expect(await stockOutCount(h)).toBe(count + 1);
  });
  it('a set sale and a sale of one of its pieces at once: only one of them goes through', async () => {
    const code = await setWith(h, ['TAG-ST-SA01', 'TAG-ST-SA02']);
    const count = await stockOutCount(h);
    const results = await Promise.all([sell(code), h.call('stockOut', { tagNos: ['TAG-ST-SA02'], ...SALE }, { session: h.deepak.session })]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 422]);
    expect(await stockOutCount(h)).toBe(count + 1);
    expect((await pieceRow(h, 'TAG-ST-SA02')).status).toBe('billed');
  });
});
