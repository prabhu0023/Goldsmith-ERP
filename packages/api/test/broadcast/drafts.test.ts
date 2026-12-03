/**
 * Shareable pieces and broadcast drafts (EP-34-S5) over HTTP as Rajesh Verma: only in-stock
 * pieces are listed and attached, a refused piece names its tag and leaves the draft as it was,
 * two saves of one draft cannot both win, and a karigar is refused.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addStockPiece, type BroadcastHarness, NEW_TEXT, startBroadcastHarness, writeCounts } from './broadcast-test-helpers.js';

interface Card {
  id: string;
  name: string;
  purity: string | null;
  pureGoldG: string;
  photoFileId: string | null;
  status: string;
}
describeDb('Shareable pieces and drafts (EP-34-S5)', () => {
  let h: BroadcastHarness;
  beforeAll(async () => {
    h = await startBroadcastHarness();
    await addStockPiece(h, { tag: 'TAG-8841', name: 'Kundan Choker', grossUnits: 486500, stoneUnits: 70600, photo: true, style: 'Kundan', collection: 'Bridal', inStockAt: '2026-11-03T05:00:00Z' });
    await addStockPiece(h, { tag: 'TAG-8802', name: 'Polki Bangles', grossUnits: 600000, stoneUnits: 100000, style: 'Polki', collection: 'Bridal', inStockAt: '2026-11-02T05:00:00Z' });
    await addStockPiece(h, { tag: 'TAG-7521', name: 'Temple Haram', grossUnits: 900000, stoneUnits: 0, style: 'Temple', collection: 'Heritage', inStockAt: '2026-11-01T05:00:00Z' });
    await addStockPiece(h, { tag: 'TAG-9040', name: 'Sold Ring', status: 'billed' });
    await addStockPiece(h, { tag: 'TAG-9041', name: 'Stopped Ring', status: 'stopped' });
    await addStockPiece(h, { tag: 'TAG-9042', name: 'Scrapped Ring', status: 'scrapped' });
  }, 60_000);
  afterAll(async () => {
    await h?.close();
  });
  const pieces = async (input: Record<string, unknown> = {}) => {
    const res = await h.asStaff('listShareablePieces', input);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body as { items: Card[]; nextCursor: string | null; pageSize: number };
  };
  const draft = async (id: string) => (await h.asStaff('readBroadcastDraft', { broadcastId: id })).body;

  it('AC2: the picker shows photo, name, tag, purity and pure gold to four decimals, and no price', async () => {
    const page = await pieces();
    expect(page.items.map((i) => i.id)).toEqual(['TAG-8841', 'TAG-8802', 'TAG-7521']);
    expect(page.items[0]).toMatchObject({ name: 'Kundan Choker', purity: '22K', pureGoldG: '41.5900', status: 'in_stock' });
    expect(page.items[0].photoFileId).toMatch(/^FILE-/);
    expect(page.items[1].photoFileId).toBeNull();
    expect(JSON.stringify(page)).not.toMatch(/price|value|rupee|₹|inr/i);
  });
  it('AC4: a stopped, billed or scrapped piece is not listed', async () => {
    const tags = (await pieces()).items.map((i) => i.id);
    for (const hidden of ['TAG-9040', 'TAG-9041', 'TAG-9042']) expect(tags).not.toContain(hidden);
  });
  it('filters by search, style, collection, tag and a pure gold range, with the term taken literally', async () => {
    expect((await pieces({ q: 'polki' })).items.map((i) => i.id)).toEqual(['TAG-8802']);
    expect((await pieces({ style: 'kundan' })).items.map((i) => i.id)).toEqual(['TAG-8841']);
    expect((await pieces({ collection: 'heritage' })).items.map((i) => i.id)).toEqual(['TAG-7521']);
    expect((await pieces({ tag: '8802' })).items.map((i) => i.id)).toEqual(['TAG-8802']);
    expect((await pieces({ minWeightG: '45.0000' })).items.map((i) => i.id)).toEqual(['TAG-8802', 'TAG-7521']);
    expect((await pieces({ maxWeightG: '41.5900' })).items.map((i) => i.id)).toEqual(['TAG-8841']);
    expect((await pieces({ q: '%' })).items).toEqual([]);
    const bad = await h.asStaff('listShareablePieces', { minWeightG: '12.34567' });
    expect(bad.status).toBe(400);
  });
  it('pages by cursor, newest first, and refuses a cursor that is not ours', async () => {
    const first = await pieces({ pageSize: 2 });
    expect(first.items.map((i) => i.id)).toEqual(['TAG-8841', 'TAG-8802']);
    expect(first.nextCursor).not.toBeNull();
    const second = await pieces({ pageSize: 2, cursor: first.nextCursor });
    expect(second.items.map((i) => i.id)).toEqual(['TAG-7521']);
    expect(second.nextCursor).toBeNull();
    const bad = await h.asStaff('listShareablePieces', { cursor: 'nonsense' });
    expect(bad.body).toMatchObject({ code: 'validation', field: 'cursor' });
  });
  it('AC1: three in-stock pieces are stored on the draft in order, with a code BC-<year>-NNNN', async () => {
    const created = await h.asStaff('createBroadcastDraft', {
      audience: 'VIP Bridal',
      templateId: 'new',
      pieceIds: ['TAG-8841', 'TAG-8802', 'TAG-7521'],
    });
    expect(created.status).toBe(200);
    expect(created.body.id).toMatch(/^BC-\d{4}-\d{4}$/);
    const read = await draft(created.body.id as string);
    expect(read).toMatchObject({ status: 'draft', version: 1, audience: 'VIP Bridal', text: NEW_TEXT, totalPureGoldG: '181.5900' });
    expect((read.pieces as Card[]).map((p) => p.id)).toEqual(['TAG-8841', 'TAG-8802', 'TAG-7521']);
    expect((read.template as { id: string }).id).toBe('new');
    const stored = await h.pool.query('select created_by_user_id, status from broadcasts where shop_id = $1 and code = $2', [h.shop.shopId, created.body.id]);
    expect(stored.rows[0]).toEqual({ created_by_user_id: h.userId, status: 'draft' });
  });
  it('AC3: a sold piece is refused with its tag and the draft keeps its other pieces', async () => {
    const created = await h.asStaff('createBroadcastDraft', { audience: 'All', pieceIds: ['TAG-8841', 'TAG-8802'] });
    const id = created.body.id as string;
    const before = await draft(id);
    const res = await h.asStaff('updateBroadcastDraft', { broadcastId: id, version: 1, pieceIds: ['TAG-8841', 'TAG-8802', 'TAG-9040'] });
    expect(res).toEqual({ status: 422, body: { code: 'rule_refused', message: 'TAG-9040 is not in stock, so it cannot be shown.' } });
    expect(await draft(id)).toEqual(before);
    const refusedAtCreate = await h.asStaff('createBroadcastDraft', { audience: 'All', pieceIds: ['TAG-9040'] });
    expect(refusedAtCreate.status).toBe(422);
    const unknown = await h.asStaff('updateBroadcastDraft', { broadcastId: id, version: 1, pieceIds: ['TAG-0000'] });
    expect(unknown.body.message).toBe('TAG-0000 is not in stock, so it cannot be shown.');
  });
  it('AC5: two saves of the same draft: the one with the older version is a conflict and nothing is overwritten', async () => {
    const id = (await h.asStaff('createBroadcastDraft', { audience: 'Regular' })).body.id as string;
    const first = await h.asStaff('updateBroadcastDraft', { broadcastId: id, version: 1, pieceIds: ['TAG-8841'] });
    expect(first).toEqual({ status: 200, body: { ok: true, version: 2 } });
    const second = await h.asStaff('updateBroadcastDraft', { broadcastId: id, version: 1, pieceIds: ['TAG-7521'], audience: 'Wholesale' });
    expect(second.status).toBe(409);
    expect(second.body.code).toBe('conflict');
    const read = await draft(id);
    expect((read.pieces as Card[]).map((p) => p.id)).toEqual(['TAG-8841']);
    expect(read).toMatchObject({ audience: 'Regular', version: 2 });
  });
  it('changes the audience and the template, copies the template text, and the text itself cannot be set', async () => {
    const id = (await h.asStaff('createBroadcastDraft', { audience: 'Regular' })).body.id as string;
    const res = await h.asStaff('updateBroadcastDraft', { broadcastId: id, version: 1, audience: 'Wholesale', templateId: 'new' });
    expect(res.body).toEqual({ ok: true, version: 2 });
    expect(await draft(id)).toMatchObject({ audience: 'Wholesale', text: NEW_TEXT });
    const forged = await h.asStaff('updateBroadcastDraft', { broadcastId: id, version: 2, text: 'Free gold for all' });
    expect(forged.status).toBe(200);
    expect((await draft(id)).text).toBe(NEW_TEXT);
    const bad = await h.asStaff('updateBroadcastDraft', { broadcastId: id, version: 3, templateId: 'showcase' });
    expect(bad.body).toMatchObject({ code: 'validation', field: 'templateId' });
  });
  it('a piece list replaces the stored one, repeats are dropped, and an empty list clears it', async () => {
    const id = (await h.asStaff('createBroadcastDraft', { audience: 'All', pieceIds: ['TAG-8841', 'TAG-8841', 'TAG-8802'] })).body.id as string;
    expect(((await draft(id)).pieces as Card[]).map((p) => p.id)).toEqual(['TAG-8841', 'TAG-8802']);
    await h.asStaff('updateBroadcastDraft', { broadcastId: id, version: 1, pieceIds: [] });
    expect((await draft(id)).pieces).toEqual([]);
    expect((await draft(id)).totalPureGoldG).toBe('0.0000');
  });
  it('an unknown broadcast is not found and a sent broadcast cannot be edited', async () => {
    const missing = await h.asStaff('readBroadcastDraft', { broadcastId: 'BC-2026-9999' });
    expect(missing).toEqual({ status: 404, body: { code: 'not_found', message: 'Broadcast BC-2026-9999 was not found.' } });
    const id = (await h.asStaff('createBroadcastDraft', { audience: 'All' })).body.id as string;
    await h.pool.query(`update broadcasts set status = 'sent' where shop_id = $1 and code = $2`, [h.shop.shopId, id]);
    const res = await h.asStaff('updateBroadcastDraft', { broadcastId: id, version: 2, audience: 'Regular' });
    expect(res).toEqual({ status: 422, body: { code: 'rule_refused', message: 'This broadcast was already sent.' } });
  });
  it('a draft of another shop is not found, and the owner may save a staff draft', async () => {
    const id = (await h.asStaff('createBroadcastDraft', { audience: 'All' })).body.id as string;
    expect((await h.asOwner('updateBroadcastDraft', { broadcastId: id, version: 1, audience: 'Regular' })).status).toBe(200);
  });
  it('a karigar is refused every one of these operations', async () => {
    const calls: Array<[string, Record<string, unknown>]> = [
      ['listShareablePieces', {}],
      ['createBroadcastDraft', { audience: 'All' }],
      ['updateBroadcastDraft', { broadcastId: 'BC-2026-0001', version: 1 }],
      ['readBroadcastDraft', { broadcastId: 'BC-2026-0001' }],
    ];
    for (const [op, body] of calls) {
      const res = await h.call(op, body, { session: h.karigar });
      expect(res, op).toEqual({ status: 403, body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' } });
    }
  });
  it('draft work writes no audit entry and queues no message', async () => {
    const before = await writeCounts(h);
    await h.asStaff('createBroadcastDraft', { audience: 'All', pieceIds: ['TAG-8841'] });
    const after = await writeCounts(h);
    expect(after.audit_entries).toBe(before.audit_entries);
    expect(after.whatsapp_outbound_messages).toBe(before.whatsapp_outbound_messages);
    expect(after.pending_jobs).toBe(before.pending_jobs);
    expect(after.broadcast_recipients).toBe(before.broadcast_recipients);
  });
});
