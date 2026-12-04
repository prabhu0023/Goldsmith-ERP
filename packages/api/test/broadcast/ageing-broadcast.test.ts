/**
 * Create Broadcast from ageing alert (EP-34-S15): the owner's "Push on WhatsApp" makes a draft with
 * the aged in-stock pieces the server finds, oldest first, and no audience. Staff are refused.
 */
import { BROADCAST_MAX_PIECES, BROADCAST_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { addStockPiece, type BroadcastHarness, broadcastAudit, startBroadcastHarness, writeCounts } from './broadcast-test-helpers.js';

const daysAgo = (n: number) => new Date(SERVER_NOW.getTime() - n * 86_400_000).toISOString();

describeDb('Create Broadcast from ageing alert (EP-34-S15)', () => {
  let h: BroadcastHarness;
  beforeAll(async () => {
    h = await startBroadcastHarness();
    await h.pool.query('update settings set ageing_threshold_days = 90 where shop_id = $1', [h.shop.shopId]);
    const days = [91, 108, 95, 100, 92, 93];
    for (const [i, d] of days.entries()) await addStockPiece(h, { tag: `TAG-A${i}`, inStockAt: daysAgo(d) });
    await addStockPiece(h, { tag: 'TAG-NEW', inStockAt: daysAgo(10) });
    await addStockPiece(h, { tag: 'TAG-OLDSOLD', inStockAt: daysAgo(120), status: 'billed' });
  }, 60_000);
  afterAll(async () => {
    await h?.close();
  });
  const create = (session = h.owner) => h.call('createBroadcastFromAgeingAlert', {}, { session });

  it('AC1, AC5: the owner gets a draft with the six aged pieces, oldest first, no audience, no message', async () => {
    const res = await create();
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ ok: true, leftOutTags: [] });
    const code = res.body.id as string;
    expect(code).toMatch(/^BC-\d{4}-\d{4}$/);
    const read = await h.asOwner('readBroadcastDraft', { broadcastId: code });
    expect(read.body).toMatchObject({ status: 'draft', audience: null, template: null, text: '' });
    expect((read.body.pieces as Array<{ id: string }>).map((p) => p.id)).toEqual(['TAG-A1', 'TAG-A3', 'TAG-A2', 'TAG-A5', 'TAG-A4', 'TAG-A0']);
    const stored = await h.pool.query('select created_by_user_id, audience from broadcasts where shop_id = $1 and code = $2', [h.shop.shopId, code]);
    expect(stored.rows[0]).toEqual({ created_by_user_id: h.ownerId, audience: null });
    // It writes no audit entry, and the preview of a draft with no audience says nobody will receive it.
    expect(await broadcastAudit(h, 'broadcast_sent')).toEqual([]);
    expect((await h.asOwner('readBroadcastPreview', { broadcastId: code })).body).toMatchObject({ reachable: 0, nobodyWillReceive: true });
  });

  it('AC2: a piece sold before the draft is made is not attached (the server reads stock now)', async () => {
    await addStockPiece(h, { tag: 'TAG-B1', inStockAt: daysAgo(150) });
    const first = await create();
    expect(((await h.asOwner('readBroadcastDraft', { broadcastId: first.body.id })).body.pieces as Array<{ id: string }>)[0].id).toBe('TAG-B1');
    await h.pool.query(`update pieces set status = 'billed' where shop_id = $1 and tag_no = 'TAG-B1'`, [h.shop.shopId]);
    const res = await create();
    const read = await h.asOwner('readBroadcastDraft', { broadcastId: res.body.id });
    expect((read.body.pieces as Array<{ id: string }>).map((p) => p.id)).toEqual(['TAG-A1', 'TAG-A3', 'TAG-A2', 'TAG-A5', 'TAG-A4', 'TAG-A0']);
  });

  it('AC4: Rajesh Verma (staff) is refused with the owner-only sentence and nothing is written', async () => {
    const before = await writeCounts(h);
    const res = await create(h.session);
    expect(res).toEqual({ status: 403, body: { code: 'forbidden', message: 'Only the owner can start a broadcast from the ageing alert.' } });
    expect(await writeCounts(h)).toEqual(before);
  });

  it('more aged pieces than a draft carries: the oldest ones are attached and the tags left out are named', async () => {
    const many = await startBroadcastHarness();
    try {
      await many.pool.query('update settings set ageing_threshold_days = 30 where shop_id = $1', [many.shop.shopId]);
      for (let i = 0; i < BROADCAST_MAX_PIECES + 2; i++) await addStockPiece(many, { tag: `TAG-M${String(i).padStart(2, '0')}`, inStockAt: daysAgo(200 - i) });
      const res = await many.call('createBroadcastFromAgeingAlert', {}, { session: many.owner });
      expect(res.body.leftOutTags).toEqual(['TAG-M50', 'TAG-M51']);
      const read = await many.asOwner('readBroadcastDraft', { broadcastId: res.body.id });
      expect(read.body.pieces).toHaveLength(BROADCAST_MAX_PIECES);
    } finally {
      await many.close();
    }
  });

  it('no threshold set, or nothing aged, is refused with a sentence', async () => {
    const none = await startBroadcastHarness();
    try {
      await addStockPiece(none, { tag: 'TAG-1', inStockAt: daysAgo(400) });
      const res = await none.call('createBroadcastFromAgeingAlert', {}, { session: none.owner });
      expect(res).toEqual({ status: 422, body: { code: 'rule_refused', message: BROADCAST_MESSAGES.noneInStock } });
    } finally {
      await none.close();
    }
  });
});
