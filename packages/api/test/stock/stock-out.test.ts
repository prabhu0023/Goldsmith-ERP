/**
 * Create Stock-out (EP-26-S2, S5, S6, S7, S8 seam, S9, S12): the real stockOut operation through
 * the production app. Races are in stock-out-concurrency.test.ts.
 */
import { PIECE_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { newUser, SERVER_NOW } from '../support/api-harness.js';
import { outboxOf, pieceRow, refused, seedPiece, stateAuditOf, transitionsOf } from './stock-test-helpers.js';
import {
  SALE,
  type StockOutHarness,
  salesCount,
  setSalesCount,
  startStockOutHarness,
  stockOutAudit,
  stockOutRows,
} from './stock-out-test-helpers.js';
const hooks = vi.hoisted(() => ({
  afterPieces: undefined as undefined | ((...args: unknown[]) => Promise<void>),
  failAuditKind: undefined as undefined | string,
  seamCalls: [] as unknown[][],
}));
vi.mock('../../src/stock/void-open-edits-for-sale.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/stock/void-open-edits-for-sale.js')>();
  return {
    ...actual,
    voidOpenEditsForSale: vi.fn(async (...args: Parameters<typeof actual.voidOpenEditsForSale>) => {
      hooks.seamCalls.push(args);
      if (hooks.afterPieces) await hooks.afterPieces(...args);
      return actual.voidOpenEditsForSale(...args);
    }),
  };
});
vi.mock('../../src/audit/audit-writer.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/audit/audit-writer.js')>();
  return {
    ...actual,
    appendAudit: vi.fn(async (...args: Parameters<typeof actual.appendAudit>) => {
      if (hooks.failAuditKind !== undefined && args[1].kind === hooks.failAuditKind) throw new Error('Forced audit failure');
      return actual.appendAudit(...args);
    }),
  };
});
describeDb('Create Stock-out (EP-26)', () => {
  let h: StockOutHarness;
  beforeAll(async () => {
    h = await startStockOutHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  beforeEach(() => {
    hooks.afterPieces = undefined;
    hooks.failAuditKind = undefined;
    hooks.seamCalls.length = 0;
    h.logged.length = 0;
  });
  const sell = (tagNos: string[], extra: Record<string, unknown> = {}, session = h.session, key?: string) =>
    h.call('stockOut', { tagNos, ...SALE, ...extra }, { session, idempotencyKey: key });
  const nothingStored = async (before: number, ...tags: string[]) => {
    expect((await stockOutRows(h)).length).toBe(before);
    for (const tag of tags) expect((await pieceRow(h, tag)).status).not.toBe('billed');
  };

  it('S2 AC1: two in-stock pieces are billed together with one sold time and one stock-out', async () => {
    await seedPiece(h, 'TAG-8841');
    await seedPiece(h, 'TAG-9040');
    const res = await sell(['TAG-8841', 'TAG-9040']);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, id: expect.stringMatching(/^SO-\d{3,}$/) });
    const [row] = (await stockOutRows(h)).filter((r) => r.code === res.body.id);
    expect(row).toMatchObject({
      seller_user_id: h.userId,
      actor_user_id: h.userId,
      billing_ref: 'REF-2026-1182',
      invoice_no: 'INV-2026-0855',
      at: SERVER_NOW,
      amount_inr: null,
      customer_id: null,
      tags: ['TAG-8841', 'TAG-9040'],
    });
    const a = await pieceRow(h, 'TAG-8841');
    const b = await pieceRow(h, 'TAG-9040');
    expect(a).toMatchObject({ status: 'billed', sold_at: SERVER_NOW });
    expect(b).toMatchObject({ status: 'billed', sold_at: SERVER_NOW });
    expect(a.stock_out_id).not.toBeNull();
    expect(a.stock_out_id).toBe(b.stock_out_id);
    expect(await transitionsOf(h, 'TAG-8841')).toEqual([
      expect.objectContaining({ to_status: 'billed', operation: 'stock_out', stock_out_id: a.stock_out_id }),
    ]);
    expect(await outboxOf(h, 'piece.billed', 'TAG-9040')).toHaveLength(1);
  });

  it('S2 AC2: a tag listed twice (any case) is one child row and counts once', async () => {
    await seedPiece(h, 'TAG-5101');
    await seedPiece(h, 'TAG-5102');
    const before = await salesCount(h, h.userId);
    const res = await sell(['TAG-5101', 'tag-5101', 'TAG-5102', 'TAG-5101']);
    expect(res.status).toBe(200);
    const row = (await stockOutRows(h)).find((r) => r.code === res.body.id);
    expect(row?.tags).toEqual(['TAG-5101', 'TAG-5102']);
    expect(await salesCount(h, h.userId)).toBe(before + 2);
    expect(await transitionsOf(h, 'TAG-5101')).toHaveLength(1);
  });

  it('resolves a typed tag to the stored tag number, and answers not_found for an unknown tag', async () => {
    await seedPiece(h, 'TAG-5201');
    const before = (await stockOutRows(h)).length;
    expect(await sell(['TAG-0000'])).toEqual({
      status: 404,
      body: { code: 'not_found', message: 'Piece TAG-0000 was not found.' },
    });
    expect((await sell(['tag-5201'])).status).toBe(200);
    expect(await pieceRow(h, 'TAG-5201')).toMatchObject({ status: 'billed' });
    expect((await stockOutRows(h)).length).toBe(before + 1);
  });

  it('S2 AC3: a stopped piece refuses the whole sale with the EP-22 stopped sentence and stores nothing', async () => {
    await seedPiece(h, 'TAG-5301');
    await seedPiece(h, 'TAG-5302', { status: 'stopped' });
    const before = (await stockOutRows(h)).length;
    const count = await salesCount(h, h.userId);
    expect(await sell(['TAG-5301', 'TAG-5302'])).toEqual(refused(PIECE_MESSAGES.stopped('TAG-5302')));
    await nothingStored(before, 'TAG-5301', 'TAG-5302');
    expect((await pieceRow(h, 'TAG-5301')).status).toBe('in_stock');
    expect(await salesCount(h, h.userId)).toBe(count);
    expect(await outboxOf(h, 'piece.billed', 'TAG-5301')).toEqual([]);
  });

  it('S2 AC4: a draft or with-owner piece is "not in stock" and nothing changes', async () => {
    await seedPiece(h, 'TAG-7914', { status: 'draft' });
    await seedPiece(h, 'TAG-7915', { status: 'with_owner' });
    await seedPiece(h, 'TAG-5401');
    const before = (await stockOutRows(h)).length;
    expect(await sell(['TAG-5401', 'TAG-7914'])).toEqual(refused('TAG-7914 is not in stock.'));
    expect(await sell(['TAG-7915'])).toEqual(refused('TAG-7915 is not in stock.'));
    await nothingStored(before, 'TAG-5401', 'TAG-7914', 'TAG-7915');
  });

  it('refuses a billed or scrapped piece with the EP-22 sentence naming the first piece in tag order', async () => {
    await seedPiece(h, 'TAG-5501', { status: 'billed' });
    await seedPiece(h, 'TAG-5502', { status: 'scrapped' });
    await seedPiece(h, 'TAG-5503');
    expect(await sell(['TAG-5502', 'TAG-5501', 'TAG-5503'])).toEqual(refused(PIECE_MESSAGES.alreadyTaken('TAG-5501')));
    expect(await sell(['TAG-5503', 'TAG-5502'])).toEqual(refused(PIECE_MESSAGES.scrapped('TAG-5502')));
    expect((await pieceRow(h, 'TAG-5503')).status).toBe('in_stock');
  });

  it('S2 AC5: a failure after the pieces were updated rolls everything back and publishes nothing', async () => {
    await seedPiece(h, 'TAG-5601');
    await seedPiece(h, 'TAG-5602');
    const before = (await stockOutRows(h)).length;
    const count = await salesCount(h, h.userId);
    const audits = (await stockOutAudit(h)).length;
    hooks.afterPieces = async () => {
      throw new Error('Forced failure after the pieces moved');
    };
    const res = await sell(['TAG-5601', 'TAG-5602']);
    expect(res.status).toBe(500);
    await nothingStored(before, 'TAG-5601', 'TAG-5602');
    expect(await salesCount(h, h.userId)).toBe(count);
    expect((await stockOutAudit(h)).length).toBe(audits);
    expect(await stateAuditOf(h, 'TAG-5601')).toEqual([]);
    expect(await outboxOf(h, 'piece.billed', 'TAG-5601')).toEqual([]);
    expect(await transitionsOf(h, 'TAG-5602')).toEqual([]);
    h.logged.length = 0;
  });

  it('S5 AC4: a request with an amount is refused as validation and stores nothing', async () => {
    await seedPiece(h, 'TAG-5701');
    const before = (await stockOutRows(h)).length;
    for (const extra of [{ amountINR: 125000 }, { amount: 5 }, { price: '10' }, { customerId: 'CU-001' }]) {
      const res = await sell(['TAG-5701'], extra);
      expect(res.status, JSON.stringify(extra)).toBe(400);
      expect(res.body.code).toBe('validation');
    }
    await nothingStored(before, 'TAG-5701');
    const { rows } = await h.pool.query('select count(amount_inr)::int as n from stock_outs where shop_id = $1', [h.shop.shopId]);
    expect(rows[0].n).toBe(0);
  });

  it('S6 AC2: a named seller is stored with the recorder as actor, and gets the count', async () => {
    await seedPiece(h, 'TAG-6101');
    await seedPiece(h, 'TAG-6102');
    const [rajesh, deepak] = [await salesCount(h, h.userId), await salesCount(h, h.deepak.id)];
    const res = await sell(['TAG-6101', 'TAG-6102'], { sellerId: h.deepak.id });
    expect(res.status).toBe(200);
    const row = (await stockOutRows(h)).find((r) => r.code === res.body.id);
    expect(row).toMatchObject({ seller_user_id: h.deepak.id, actor_user_id: h.userId });
    expect(await salesCount(h, h.deepak.id)).toBe(deepak + 2);
    expect(await salesCount(h, h.userId)).toBe(rajesh);
  });

  it('S6 AC3, AC4: a deactivated user, a karigar and an unknown or malformed id are refused as seller', async () => {
    const gone = await newUser(h.pool, h.shop, { name: 'Gone Staff', role: 'staff', status: 'deactivated' });
    const pending = await newUser(h.pool, h.shop, { name: 'Not Yet', role: 'staff', status: 'pending_activation' });
    await seedPiece(h, 'TAG-6201');
    const before = (await stockOutRows(h)).length;
    const sentence = 'Pick an active staff member as the seller.';
    for (const sellerId of [gone, pending, h.karigar.id, '3f2b9c1e-8a4d-4c55-9a53-0c6f7a5b1d11', 'not-a-uuid', 'Deepak']) {
      expect(await sell(['TAG-6201'], { sellerId }), sellerId).toEqual(refused(sentence));
    }
    await nothingStored(before, 'TAG-6201');
  });

  it('S6 AC5: the owner may sell, and is the seller when the field is left out', async () => {
    await seedPiece(h, 'TAG-6301');
    const res = await sell(['TAG-6301'], {}, h.owner);
    expect(res.status).toBe(200);
    const row = (await stockOutRows(h)).find((r) => r.code === res.body.id);
    expect(row).toMatchObject({ seller_user_id: h.ownerId, actor_user_id: h.ownerId });
    expect(await salesCount(h, h.ownerId)).toBeGreaterThanOrEqual(1);
  });

  it('refuses a karigar with forbidden', async () => {
    await seedPiece(h, 'TAG-6401');
    const res = await sell(['TAG-6401'], {}, h.karigar.session);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('forbidden');
    expect((await pieceRow(h, 'TAG-6401')).status).toBe('in_stock');
  });

  it('S7 AC2, AC3: an empty list, a blank reference and a blank invoice number get the prototype sentences in order', async () => {
    await seedPiece(h, 'TAG-7101');
    const before = (await stockOutRows(h)).length;
    expect(await sell([])).toEqual(refused('Add the pieces that are leaving.'));
    expect(await sell([], { reference: ' ', invoiceNo: '' })).toEqual(refused('Add the pieces that are leaving.'));
    expect(await sell(['TAG-7101'], { reference: '   ', invoiceNo: '' })).toEqual(refused('Enter the reference number.'));
    expect(await sell(['TAG-7101'], { reference: '' })).toEqual(refused('Enter the reference number.'));
    expect(await sell(['TAG-7101'], { invoiceNo: '  ' })).toEqual(
      refused('Enter the tax invoice number from your billing book.'),
    );
    expect(await sell(['TAG-7101'], { invoiceNo: '' })).toEqual(refused('Enter the tax invoice number from your billing book.'));
    await nothingStored(before, 'TAG-7101');
  });

  it('S7 AC4: the reference and invoice number are stored trimmed, with no format or uniqueness rule', async () => {
    await seedPiece(h, 'TAG-7201');
    await seedPiece(h, 'TAG-7202');
    const first = await sell(['TAG-7201'], { reference: ' REF 1 ', invoiceNo: ' INV-2026-0855 ' });
    const second = await sell(['TAG-7202'], { reference: 'REF 1', invoiceNo: 'INV-2026-0855' });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const rows = (await stockOutRows(h)).filter((r) => [first.body.id, second.body.id].includes(r.code));
    expect(rows.map((r) => [r.billing_ref, r.invoice_no])).toEqual([
      ['REF 1', 'INV-2026-0855'],
      ['REF 1', 'INV-2026-0855'],
    ]);
  });

  it('S7 AC5: the same Idempotency-Key twice gives one stock-out and the same id', async () => {
    await seedPiece(h, 'TAG-7301');
    const before = (await stockOutRows(h)).length;
    const first = await sell(['TAG-7301'], {}, h.session, 'sale-key-7301');
    const again = await sell(['TAG-7301'], {}, h.session, 'sale-key-7301');
    expect(first.status).toBe(200);
    expect(again).toEqual(first);
    expect((await stockOutRows(h)).length).toBe(before + 1);
    expect(await transitionsOf(h, 'TAG-7301')).toHaveLength(1);
  });

  it('S8 seam: voidOpenEditsForSale is called once, after the pieces are billed, inside the transaction', async () => {
    await seedPiece(h, 'TAG-8101');
    await seedPiece(h, 'TAG-8102');
    const seen: Array<{ statuses: string[]; stockOut: number }> = [];
    hooks.afterPieces = async (...args) => {
      const [tx, , sale] = args as [{ client: import('pg').PoolClient }, unknown, { tagNos: string[]; stockOutCode: string }];
      const pieces = await tx.client.query<{ status: string }>(
        'select status from pieces where tag_no = any($1::text[]) order by tag_no',
        [sale.tagNos],
      );
      const header = await tx.client.query('select 1 from stock_outs where shop_id = $1 and code = $2', [h.shop.shopId, sale.stockOutCode]);
      seen.push({ statuses: pieces.rows.map((r) => r.status), stockOut: header.rowCount ?? 0 });
    };
    const res = await sell(['TAG-8102', 'TAG-8101']);
    expect(res.status).toBe(200);
    expect(hooks.seamCalls).toHaveLength(1);
    const [, , sale] = hooks.seamCalls[0] as [unknown, unknown, { tagNos: string[]; stockOutCode: string }];
    expect(sale).toEqual({ tagNos: ['TAG-8102', 'TAG-8101'], stockOutCode: res.body.id });
    expect(seen).toEqual([{ statuses: ['billed', 'billed'], stockOut: 1 }]);
  });

  it('S8 AC3, AC4: a refused sale leaves an open edit on an untouched piece unchanged, and does not call the seam', async () => {
    const id = await seedPiece(h, 'TAG-8201');
    await seedPiece(h, 'TAG-8202', { status: 'stopped' });
    await h.pool.query(
      `insert into piece_edits (shop_id, code, piece_id, field, before_units, after_units, status)
       values ($1, 'ED-8201', $2, 'grossG', 486500, 486100, 'token_sent')`,
      [h.shop.shopId, id],
    );
    expect((await sell(['TAG-8201', 'TAG-8202'])).status).toBe(422);
    expect(hooks.seamCalls).toHaveLength(0);
    const { rows } = await h.pool.query('select status from piece_edits where shop_id = $1 and code = $2', [h.shop.shopId, 'ED-8201']);
    expect(rows).toEqual([{ status: 'token_sent' }]);
  });

  it('S9 AC1: the seller count goes from 18 to 20 for a two-piece sale', async () => {
    await setSalesCount(h, h.userId, 18);
    await seedPiece(h, 'TAG-9101');
    await seedPiece(h, 'TAG-9102');
    expect((await sell(['TAG-9101', 'TAG-9102'])).status).toBe(200);
    expect(await salesCount(h, h.userId)).toBe(20);
  });

  it('S9 AC2: with Deepak as seller his count rises by 2 and the recorder\'s is unchanged', async () => {
    await setSalesCount(h, h.userId, 18);
    await setSalesCount(h, h.deepak.id, 3);
    await seedPiece(h, 'TAG-9201');
    await seedPiece(h, 'TAG-9202');
    expect((await sell(['TAG-9201', 'TAG-9202'], { sellerId: h.deepak.id })).status).toBe(200);
    expect(await salesCount(h, h.deepak.id)).toBe(5);
    expect(await salesCount(h, h.userId)).toBe(18);
  });

  it('S9 AC3: a refused sale changes no count', async () => {
    await setSalesCount(h, h.userId, 18);
    await seedPiece(h, 'TAG-9301', { status: 'billed' });
    expect((await sell(['TAG-9301'])).status).toBe(422);
    expect(await salesCount(h, h.userId)).toBe(18);
  });

  it('does not touch the users row or its version when it counts the sale', async () => {
    await seedPiece(h, 'TAG-9401');
    const before = await h.pool.query('select version from users where id = $1', [h.userId]);
    expect((await sell(['TAG-9401'])).status).toBe(200);
    expect((await h.pool.query('select version from users where id = $1', [h.userId])).rows).toEqual(before.rows);
  });

  it('S12 AC1: the stock_out entry names the actor, seller, reference, invoice, pieces and statuses before and after', async () => {
    await seedPiece(h, 'TAG-A101');
    await seedPiece(h, 'TAG-A102');
    const audits = (await stockOutAudit(h)).length;
    const res = await sell(['TAG-A101', 'TAG-A102']);
    const entries = await stockOutAudit(h);
    expect(entries).toHaveLength(audits + 1);
    const entry = entries.find((e) => e.entity_id === res.body.id);
    expect(entry).toMatchObject({
      actor_id: h.userId,
      actor_name: 'Rajesh Verma',
      actor_role: 'staff',
      at: SERVER_NOW,
      entity_type: 'stock_out',
      entity_id: res.body.id,
      summary: '2 pieces out · INV-2026-0855',
    });
    expect(JSON.parse(entry?.detail ?? '{}')).toEqual({
      sellerId: h.userId,
      sellerName: 'Rajesh Verma',
      reference: 'REF-2026-1182',
      invoiceNo: 'INV-2026-0855',
      tags: ['TAG-A101', 'TAG-A102'],
    });
    expect(entry?.before_value).toEqual({
      pieces: [
        { tagNo: 'TAG-A101', status: 'in_stock' },
        { tagNo: 'TAG-A102', status: 'in_stock' },
      ],
    });
    expect(entry?.after_value).toEqual({
      stockOutId: res.body.id,
      pieces: [
        { tagNo: 'TAG-A101', status: 'billed' },
        { tagNo: 'TAG-A102', status: 'billed' },
      ],
    });
    expect(await stateAuditOf(h, 'TAG-A101')).toHaveLength(1);
    expect(JSON.stringify(entry)).not.toMatch(/amount|price|inr/i);
  });

  it('S12 AC1: a one-piece sale reads "1 piece out"', async () => {
    await seedPiece(h, 'TAG-A111');
    const res = await sell(['TAG-A111']);
    expect((await stockOutAudit(h)).find((e) => e.entity_id === res.body.id)?.summary).toBe('1 piece out · INV-2026-0855');
  });

  it('S12 AC2: with Deepak as seller the entry has Rajesh as actor and Deepak as seller', async () => {
    await seedPiece(h, 'TAG-A201');
    const res = await sell(['TAG-A201'], { sellerId: h.deepak.id });
    const entry = (await stockOutAudit(h)).find((e) => e.entity_id === res.body.id);
    expect(entry).toMatchObject({ actor_id: h.userId, actor_name: 'Rajesh Verma' });
    expect(JSON.parse(entry?.detail ?? '{}')).toMatchObject({ sellerId: h.deepak.id, sellerName: 'Deepak Rao' });
  });

  it('S12 AC3: an audit failure rolls the whole sale back', async () => {
    await seedPiece(h, 'TAG-A301');
    const before = (await stockOutRows(h)).length;
    const count = await salesCount(h, h.userId);
    hooks.failAuditKind = 'stock_out';
    expect((await sell(['TAG-A301'])).status).toBe(500);
    await nothingStored(before, 'TAG-A301');
    expect(await salesCount(h, h.userId)).toBe(count);
    expect(await outboxOf(h, 'piece.billed', 'TAG-A301')).toEqual([]);
    h.logged.length = 0;
  });

  it('S12 AC4: a refused sale writes no stock_out entry', async () => {
    await seedPiece(h, 'TAG-A401', { status: 'stopped' });
    const audits = (await stockOutAudit(h)).length;
    expect((await sell(['TAG-A401'])).status).toBe(422);
    expect((await stockOutAudit(h)).length).toBe(audits);
  });

  it('S12 AC5: staff cannot list the audit log; the owner sees the entry under the stock-out group', async () => {
    await seedPiece(h, 'TAG-A501');
    const res = await sell(['TAG-A501']);
    expect((await h.call('listAuditEntries', {}, { session: h.session })).status).toBe(403);
    const list = await h.asOwner('listAuditEntries', { group: 'stock-out' });
    expect(list.status).toBe(200);
    const items = list.body.items as Array<{ kind: string; entityId: string; summary: string }>;
    expect(items).toContainEqual(expect.objectContaining({ kind: 'stock_out', entityId: res.body.id, summary: '1 piece out · INV-2026-0855' }));
  });

  it('continues the SO- code after the highest one and leaves no value on the sale', async () => {
    await seedPiece(h, 'TAG-B101');
    await seedPiece(h, 'TAG-B102');
    const a = await sell(['TAG-B101']);
    const b = await sell(['TAG-B102']);
    const n = (id: unknown) => Number(String(id).slice(3));
    expect(n(b.body.id)).toBe(n(a.body.id) + 1);
    const { rows } = await h.pool.query('select value_inr from pieces where tag_no in ($1, $2)', ['TAG-B101', 'TAG-B102']);
    expect(rows).toEqual([{ value_inr: null }, { value_inr: null }]);
  });
});
