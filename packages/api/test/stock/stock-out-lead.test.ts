/**
 * Stock-out for a lead (EP-26, EP-30, sold from stock): a sale for a lead stores the lead and the
 * customer, writes the customer's history, settles the lead (sold in part, sold in full gives
 * converted) and audits it with codes only. Refusals write nothing.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addCustomer } from '../customers/customer-test-helpers.js';
import { describeDb } from '../db/db-test-helpers.js';
import { addKindPiece, addLineLead, refusedWith, routeLineToPiece } from '../leads/lead-routing-helpers.js';
import { type LeadsHarness, leadRow, startLeadsHarness } from '../leads/lead-test-helpers.js';
import { SALE } from './stock-out-test-helpers.js';

describeDb('Create Stock-out for a lead (EP-30, sold from stock)', () => {
  let h: LeadsHarness;
  beforeAll(async () => {
    h = await startLeadsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const sell = (tagNos: string[], extra: Record<string, unknown>) => h.asStaff('stockOut', { tagNos, ...SALE, ...extra });
  const stockOuts = async () => (await h.pool.query('select 1 from stock_outs where shop_id = $1', [h.shop.shopId])).rowCount;
  const history = async (customerId: string) =>
    (await h.pool.query('select tag_no, position, pure_units::text as pure_units from customer_history where customer_id = $1 order by position', [customerId])).rows;
  const withCustomer = async (code: string, customerId: string) =>
    h.pool.query('update leads set customer_id = $3 where shop_id = $1 and code = $2', [h.shop.shopId, code, customerId]);
  const state = async (code: string) => (await leadRow(h, code))?.state;
  const linked = async (code: string, lines: Array<{ name: string; qty?: number }>, tags: Array<[number, string]>) => {
    await addLineLead(h, code, lines, 'being_worked', h.userId);
    for (const [lineNo, tag] of tags) await routeLineToPiece(h, code, lineNo, await addKindPiece(h, tag, lines[lineNo].name));
  };

  it('sold in part keeps the lead being_worked; sold in full converts it; the lead customer gets the history and the audit holds codes only', async () => {
    const customer = await addCustomer(h, { name: 'Meera Iyer', phone: '+91 98840 21107' });
    await linked('LD-2026-601', [{ name: 'Ring' }, { name: 'Bangle' }], [[0, 'TAG-6011'], [1, 'TAG-6012']]);
    await withCustomer('LD-2026-601', customer.id);
    const first = await sell(['TAG-6011'], { leadId: 'LD-2026-601' });
    expect(first.status).toBe(200);
    expect(await state('LD-2026-601')).toBe('being_worked');
    const second = await sell(['TAG-6012'], { leadId: 'LD-2026-601' });
    expect(second.status).toBe(200);
    expect(await state('LD-2026-601')).toBe('converted');
    expect(await history(customer.id)).toEqual([
      { tag_no: 'TAG-6011', position: 0, pure_units: '415900' },
      { tag_no: 'TAG-6012', position: 1, pure_units: '415900' },
    ]);
    const read = await h.asStaff('readStockOut', { stockOutId: second.body.id });
    expect(read.body.stockOut).toMatchObject({ leadId: 'LD-2026-601', customerId: customer.code });
    const routing = (await h.asStaff('readLeadRouting', { leadId: 'LD-2026-601' })).body.lead;
    expect(routing).toMatchObject({ fulfilment: 'stock', soldLineCount: 2 });
    const entries = (await h.pool.query(`select * from audit_entries where shop_id = $1 and kind = 'lead_sold_from_stock' and entity_id = 'LD-2026-601'`, [h.shop.shopId])).rows;
    expect(entries).toHaveLength(2);
    expect(JSON.stringify(entries)).not.toMatch(/Test customer|Meera|90000|98840/);
  });

  it('a line of 2 is converted only when both pieces are sold', async () => {
    await addLineLead(h, 'LD-2026-602', [{ name: 'Bangle', qty: 2 }], 'being_worked', h.userId);
    await routeLineToPiece(h, 'LD-2026-602', 0, await addKindPiece(h, 'TAG-6021', 'Bangle'));
    await routeLineToPiece(h, 'LD-2026-602', 0, await addKindPiece(h, 'TAG-6022', 'Bangle'));
    const customer = await addCustomer(h, { name: 'Walk In', phone: null });
    expect((await sell(['TAG-6021'], { leadId: 'LD-2026-602', customerId: customer.code })).status).toBe(200);
    expect(await state('LD-2026-602')).toBe('being_worked');
    expect((await sell(['TAG-6022'], { leadId: 'LD-2026-602', customerId: customer.code })).status).toBe(200);
    expect(await state('LD-2026-602')).toBe('converted');
  });

  it('a piece not linked to the lead is refused and nothing is written', async () => {
    const customer = await addCustomer(h, { name: 'Anita', phone: null });
    await linked('LD-2026-603', [{ name: 'Ring' }], [[0, 'TAG-6031']]);
    await addKindPiece(h, 'TAG-6032');
    const before = await stockOuts();
    expect(await sell(['TAG-6031', 'TAG-6032'], { leadId: 'LD-2026-603', customerId: customer.code })).toEqual(refusedWith('TAG-6032 is not linked to this lead.'));
    expect(await stockOuts()).toBe(before);
    expect(await history(customer.id)).toEqual([]);
    expect((await h.pool.query(`select status from pieces where shop_id = $1 and tag_no = 'TAG-6031'`, [h.shop.shopId])).rows[0].status).toBe('in_stock');
  });

  it('a lead with no customer and none given is refused', async () => {
    await linked('LD-2026-604', [{ name: 'Ring' }], [[0, 'TAG-6041']]);
    const before = await stockOuts();
    expect(await sell(['TAG-6041'], { leadId: 'LD-2026-604' })).toEqual(refusedWith('Pick the customer for this sale.'));
    expect(await stockOuts()).toBe(before);
  });

  it('a piece already taken is refused with nothing written', async () => {
    const customer = await addCustomer(h, { name: 'Kavya', phone: null });
    await linked('LD-2026-605', [{ name: 'Ring' }], [[0, 'TAG-6051']]);
    expect((await sell(['TAG-6051'], {})).status).toBe(200);
    const before = await stockOuts();
    expect((await sell(['TAG-6051'], { leadId: 'LD-2026-605', customerId: customer.code })).status).toBe(422);
    expect(await stockOuts()).toBe(before);
    expect(await history(customer.id)).toEqual([]);
    expect(await state('LD-2026-605')).toBe('being_worked');
  });

  it('a lost lead and a lead that needs a glance are refused', async () => {
    const customer = await addCustomer(h, { name: 'Divya', phone: null });
    for (const [code, tag, leadState, message] of [
      ['LD-2026-606', 'TAG-6061', 'lost', 'This lead is closed.'],
      ['LD-2026-607', 'TAG-6071', 'needs_glance', 'Check and keep this lead before converting it.'],
    ] as const) {
      await addLineLead(h, code, [{ name: 'Ring' }], leadState);
      await routeLineToPiece(h, code, 0, await addKindPiece(h, tag, 'Ring'));
      expect(await sell([tag], { leadId: code, customerId: customer.code })).toEqual(refusedWith(message));
    }
    expect(await history(customer.id)).toEqual([]);
  });

  it('a lead with a sale cannot be marked lost; a customer without a lead still gets history', async () => {
    const customer = await addCustomer(h, { name: 'Sunita', phone: null });
    await linked('LD-2026-608', [{ name: 'Ring' }, { name: 'Bangle' }], [[0, 'TAG-6081'], [1, 'TAG-6082']]);
    expect((await sell(['TAG-6081'], { leadId: 'LD-2026-608', customerId: customer.code })).status).toBe(200);
    expect(await h.asStaff('markLeadLost', { leadId: 'LD-2026-608', reason: 'Changed mind' })).toEqual(refusedWith('A lead with a sale cannot be marked lost.'));
    expect(await state('LD-2026-608')).toBe('being_worked');
    await addKindPiece(h, 'TAG-6091');
    expect((await sell(['TAG-6091'], { customerId: customer.code })).status).toBe(200);
    expect((await history(customer.id)).map((r) => r.tag_no)).toEqual(['TAG-6081', 'TAG-6091']);
  });

  it('a tag sold on another lead is shown on this lead at once, does not count toward it, and its stock-out is refused', async () => {
    const customer = await addCustomer(h, { name: 'Lata', phone: null });
    await linked('LD-2026-610', [{ name: 'Ring' }], [[0, 'TAG-6101']]);
    await linked('LD-2026-611', [{ name: 'Ring' }], []);
    await routeLineToPiece(h, 'LD-2026-611', 0, (await h.pool.query<{ id: string }>(`select id from pieces where shop_id = $1 and tag_no = 'TAG-6101'`, [h.shop.shopId])).rows[0].id);
    expect((await sell(['TAG-6101'], { leadId: 'LD-2026-610', customerId: customer.code })).status).toBe(200);
    const sentence = 'TAG-6101 was sold on another lead. Unlink it and link a new tag.';
    const line = ((await h.asStaff('readLeadRouting', { leadId: 'LD-2026-611' })).body.lead as { lines: Array<{ route: { pieces: Array<Record<string, unknown>> } }> }).lines[0];
    expect(line.route.pieces[0]).toMatchObject({ tagNo: 'TAG-6101', soldOn: null, soldElsewhere: true, notice: sentence });
    expect(await sell(['TAG-6101'], { leadId: 'LD-2026-611', customerId: customer.code })).toEqual(refusedWith(sentence));
    expect(await state('LD-2026-611')).toBe('being_worked');
    expect(((await h.asStaff('readLeadRouting', { leadId: 'LD-2026-611' })).body.lead as { soldLineCount: number }).soldLineCount).toBe(0);
    expect((await h.asStaff('unlinkLeadLine', { leadId: 'LD-2026-611', lineNo: 0, tagNo: 'TAG-6101' })).status).toBe(200);
  });
});
