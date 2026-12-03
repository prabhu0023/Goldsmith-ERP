/**
 * List Piece edit history (EP-25-S13, server): a piece's applied, refused and void proposals,
 * newest decision first, with the open one apart and no token data.
 */
import { MIN } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { loadShopContext } from '../../src/db/shop-context.js';
import type { OperationCtx } from '../../src/pipeline/registry.js';
import { updatePieceState } from '../../src/stock/index.js';
import { describeDb } from '../db/db-test-helpers.js';
import { inTransaction } from '../live/live-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { addEpicPieces, type EditsHarness, proposed, startEditsHarness } from './edits-test-helpers.js';
type Item = Record<string, unknown>;
describeDb('listPieceEditHistory (EP-25-S13)', () => {
  let h: EditsHarness;
  let refusedCode: string;
  let appliedCode: string;
  const appliedAt = new Date(SERVER_NOW.getTime() + 5 * MIN);
  beforeAll(async () => {
    h = await startEditsHarness();
    await addEpicPieces(h);
    // An earlier proposal on TAG-8841 that the owner refused, then ED-102 applied (apply is EP-25-S7).
    refusedCode = await proposed(h, h.deepak, { tagNo: 'TAG-8841', field: 'name', to: 'Kundan Choker', reason: 'Shorter name for the tag.' });
    expect((await h.call('refuseEdit', { editId: refusedCode, reason: 'Keep the full name.' }, { session: h.owner.session })).status).toBe(200);
    appliedCode = await proposed(h, h.rajesh, { tagNo: 'TAG-8841', field: 'grossG', to: '48.6100' });
    await h.pool.query(
      `update piece_edits set status = 'applied', decided_by_id = $3, decided_by_name = 'Sanjay Seth', decided_at = $4
        where shop_id = $1 and code = $2`,
      [h.shop.shopId, appliedCode, h.owner.id, appliedAt],
    );
  });
  afterAll(async () => {
    await h?.close();
  });
  const history = (session: string, body: Record<string, unknown>) => h.call('listPieceEditHistory', body, { session });
  it('S13 AC1: Rajesh reads TAG-8841: the applied gross edit, then the refused one below it', async () => {
    const res = await history(h.rajesh.session, { tagNo: 'TAG-8841' });
    expect(res.status).toBe(200);
    const items = res.body.items as Item[];
    expect(items.map((i) => i.editId)).toEqual([appliedCode, refusedCode]);
    expect(items[0]).toMatchObject({
      status: 'applied',
      field: 'grossG',
      from: '48.6500',
      to: '48.6100',
      deltaG: '-0.0400',
      proposedBy: { name: 'Rajesh Verma' },
      decidedBy: { name: 'Sanjay Seth' },
      decidedAt: appliedAt.toISOString(),
      token: null,
    });
    expect(items[1]).toMatchObject({
      status: 'refused',
      field: 'name',
      from: 'Antique Kundan Choker',
      to: 'Kundan Choker',
      proposedBy: { name: 'Deepak Rao' },
      reason: 'Shorter name for the tag.',
      decidedBy: { name: 'Sanjay Seth' },
      refuseReason: 'Keep the full name.',
    });
    expect(res.body.open).toBeNull();
    const first = await history(h.rajesh.session, { tagNo: 'TAG-8841', pageSize: 1 });
    expect((first.body.items as Item[]).map((i) => i.editId)).toEqual([appliedCode]);
    const second = await history(h.rajesh.session, { tagNo: 'TAG-8841', pageSize: 1, cursor: first.body.nextCursor });
    expect((second.body.items as Item[]).map((i) => i.editId)).toEqual([refusedCode]);
    expect(second.body.nextCursor).toBeNull();
  });
  it('S13 AC2: an open proposal is not history; it comes back as the open one', async () => {
    const code = await proposed(h, h.deepak, { tagNo: 'TAG-8841', field: 'stoneCount', to: '5' });
    const res = await history(h.deepak.session, { tagNo: 'tag-8841' });
    expect((res.body.items as Item[]).map((i) => i.editId)).toEqual([appliedCode, refusedCode]);
    expect(res.body.open).toEqual({ editId: code, field: 'stoneCount', proposedBy: { name: 'Deepak Rao' }, status: 'proposed' });
  });
  it('S13 AC3: a proposal voided by the sale is listed on the billed piece as void, sold', async () => {
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-9012', field: 'stoneCount', to: '5' });
    await inTransaction(h.pool, async (tx) => {
      const ctx: OperationCtx = {
        by: { id: h.deepak.id, name: 'Deepak Rao', role: 'staff' },
        at: SERVER_NOW,
        shop: await loadShopContext(tx.client, h.shop.shopId),
      };
      return updatePieceState(tx, ctx, { tagNos: ['TAG-9012'], to: 'billed', operation: 'stock_out' });
    });
    const res = await history(h.owner.session, { tagNo: 'TAG-9012' });
    expect(res.body.items).toEqual([
      expect.objectContaining({ editId: code, status: 'void', voidReason: 'sold', pieceStatus: 'billed', decidedBy: { name: 'Deepak Rao' } }),
    ]);
    expect(res.body.open).toBeNull();
  });
  it('S13 AC4: Vijay Kumar (karigar) is forbidden; an unknown tag is not_found; a bad cursor is a validation refusal', async () => {
    expect(await history(h.karigar.session, { tagNo: 'TAG-8841' })).toEqual({
      status: 403,
      body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' },
    });
    expect(await history(h.rajesh.session, { tagNo: 'TAG-0000' })).toEqual({
      status: 404,
      body: { code: 'not_found', message: 'Piece TAG-0000 was not found.' },
    });
    const bad = await history(h.rajesh.session, { tagNo: 'TAG-8841', cursor: 'not-a-cursor' });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('validation');
  });
  it('S13 AC5: the history holds no token data', async () => {
    const { rows } = await h.pool.query<{ id: string }>(
      `insert into edit_tokens (shop_id, edit_id, token_hash, issued_at, expires_at, used_at, used_reason)
       select shop_id, id, 'test-hash', $3, $3::timestamptz + interval '10 minutes', $4, 'applied'
         from piece_edits where shop_id = $1 and code = $2 returning id`,
      [h.shop.shopId, appliedCode, SERVER_NOW, appliedAt],
    );
    const tokenId = rows[0].id;
    const res = await history(h.owner.session, { tagNo: 'TAG-8841' });
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(tokenId);
    expect(text).not.toMatch(/hash|\d{6}/);
    expect((res.body.items as Item[]).every((i) => i.token === null)).toBe(true);
  });
});
