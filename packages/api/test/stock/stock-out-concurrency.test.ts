/**
 * Stock-out races (EP-26-S3, S9 AC4): of several sales that reach one piece at once, one commits
 * and every other is refused with the EP-22 "already taken" sentence and stores nothing. Two sales
 * with the same pieces in opposite order finish without a deadlock.
 */
import { PIECE_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { expectExactlyOne, releaseTogether } from '../support/concurrency.js';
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
describeDb('stock-out races (EP-26-S3, S9)', () => {
  let h: StockOutHarness;
  beforeAll(async () => {
    h = await startStockOutHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const sell = (tagNos: string[], session: string, extra: Record<string, unknown> = {}) =>
    h.call('stockOut', { tagNos, ...SALE, ...extra }, { session });
  const piecesOf = (tag: string) => stateAuditOf(h, tag);

  it('S3 AC1: Rajesh and Deepak sell TAG-8841 at once; one wins and the other gets "already taken"', async () => {
    await seedPiece(h, 'TAG-8841');
    const { winner, losers } = expectExactlyOne(
      await releaseTogether([() => sell(['TAG-8841'], h.session), () => sell(['TAG-8841'], h.deepak.session)]),
    );
    expect(losers).toEqual([refused(PIECE_MESSAGES.alreadyTaken('TAG-8841'))]);
    expect(winner.body.id).toMatch(/^SO-/);
    expect((await stockOutRows(h)).filter((r) => r.tags.includes('TAG-8841'))).toHaveLength(1);
  });

  it('S3 AC2: a losing sale of two pieces stores nothing, leaves the other piece in stock and can sell it alone', async () => {
    await seedPiece(h, 'TAG-8851');
    await seedPiece(h, 'TAG-9040');
    expect((await sell(['TAG-8851'], h.session)).status).toBe(200);
    const rows = (await stockOutRows(h)).length;
    const audits = (await stockOutAudit(h)).length;
    const count = await salesCount(h, h.deepak.id);
    expect(await sell(['TAG-8851', 'TAG-9040'], h.deepak.session)).toEqual(refused(PIECE_MESSAGES.alreadyTaken('TAG-8851')));
    expect((await pieceRow(h, 'TAG-9040')).status).toBe('in_stock');
    expect((await stockOutRows(h)).length).toBe(rows);
    expect((await stockOutAudit(h)).length).toBe(audits);
    expect(await salesCount(h, h.deepak.id)).toBe(count);
    expect(await piecesOf('TAG-9040')).toEqual([]);
    expect(await outboxOf(h, 'piece.billed', 'TAG-9040')).toEqual([]);
    expect((await sell(['TAG-9040'], h.deepak.session)).status).toBe(200);
    expect(await salesCount(h, h.deepak.id)).toBe(count + 1);
  });

  it('S3 AC4: of 20 parallel sales of one piece, 1 succeeds and 19 get "already taken"', async () => {
    await seedPiece(h, 'TAG-8861');
    const calls = Array.from({ length: 20 }, (_, i) => () => sell(['TAG-8861'], i % 2 === 0 ? h.session : h.deepak.session));
    const { losers } = expectExactlyOne(await releaseTogether(calls));
    expect(losers).toEqual(Array.from({ length: 19 }, () => refused(PIECE_MESSAGES.alreadyTaken('TAG-8861'))));
    expect((await stockOutRows(h)).filter((r) => r.tags.includes('TAG-8861'))).toHaveLength(1);
    expect(await transitionsOf(h, 'TAG-8861')).toHaveLength(1);
    expect(await outboxOf(h, 'piece.billed', 'TAG-8861')).toHaveLength(1);
    expect(h.logged).toEqual([]);
  });

  it('S3 AC5: a piece linked to a lead line sells to a walk-in; a link reserves nothing', async () => {
    await seedPiece(h, 'TAG-8871');
    const lead = await h.call('createLead', { customerName: 'Meera Iyer', items: [{ name: 'Polki kada', qty: 1 }] }, { session: h.session });
    expect(lead.status).toBe(200);
    await h.pool.query(
      `update lead_items set route_kind = 'stock', route_piece_id = (select id from pieces where shop_id = $1 and tag_no = 'TAG-8871')
        where lead_id = (select id from leads where shop_id = $1 and code = $2)`,
      [h.shop.shopId, lead.body.id],
    );
    expect((await sell(['TAG-8871'], h.deepak.session)).status).toBe(200);
    expect(await sell(['TAG-8871'], h.session)).toEqual(refused(PIECE_MESSAGES.alreadyTaken('TAG-8871')));
  });

  it('S9 AC4: two sales of 1 and 3 pieces by one seller at once raise the count by exactly 4', async () => {
    await setSalesCount(h, h.userId, 10);
    for (const tag of ['TAG-8881', 'TAG-8882', 'TAG-8883', 'TAG-8884']) await seedPiece(h, tag);
    const answers = await releaseTogether([
      () => sell(['TAG-8881'], h.session),
      () => sell(['TAG-8882', 'TAG-8883', 'TAG-8884'], h.deepak.session, { sellerId: h.userId }),
    ]);
    expect(answers.map((a) => a.status)).toEqual([200, 200]);
    expect(await salesCount(h, h.userId)).toBe(14);
  });

  it('two sales of the same pieces in opposite order finish without a deadlock', async () => {
    await seedPiece(h, 'TAG-8891');
    await seedPiece(h, 'TAG-8892');
    const answers = await releaseTogether([
      () => sell(['TAG-8891', 'TAG-8892'], h.session),
      () => sell(['TAG-8892', 'TAG-8891'], h.deepak.session),
    ]);
    const { losers } = expectExactlyOne(answers);
    expect(losers).toHaveLength(1);
    expect(losers[0].body.message).toMatch(/is already taken\./);
    expect(h.logged).toEqual([]);
    expect((await pieceRow(h, 'TAG-8891')).status).toBe('billed');
    expect((await pieceRow(h, 'TAG-8892')).status).toBe('billed');
  });
});
