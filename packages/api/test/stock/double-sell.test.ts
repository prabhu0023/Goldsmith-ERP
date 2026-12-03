/**
 * One sale wins (EP-22-S6): the transition module locks the piece row and checks the state before
 * the version, so of two (or 20) sellers exactly one bills the piece and every other is refused
 * with "already taken", storing nothing. The sale operation is EP-26; until then the fixture
 * sellPiece makes a stock-out record and calls the module as EP-26 will.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { expectExactlyOne, raceRuns, releaseTogether } from '../support/concurrency.js';
import {
  outboxOf,
  pieceRow,
  refused,
  type StockHarness,
  seedPiece,
  stateAuditOf,
  startStockHarness,
  transitionsOf,
} from './stock-test-helpers.js';

const TAKEN = (tag: string) => `${tag} is already taken. It was billed a moment ago.`;

describeDb('one sale of a piece wins (EP-22-S6)', () => {
  let h: StockHarness;
  beforeAll(async () => {
    h = await startStockHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const sell = (tag: string, session: string) => h.call('sellPiece', { pieceId: tag }, { session });
  const stockOuts = async () =>
    (await h.pool.query<{ code: string }>('select code from stock_outs where shop_id = $1 order by code', [h.shop.shopId])).rows.map(
      (r) => r.code,
    );

  it('S6 AC1, AC2: Rajesh and Deepak sell TAG-8841 at once; one bills it, the other is "already taken" and stores nothing', async () => {
    for (let run = 0; run < raceRuns(); run++) {
      // Run 0 is the recorded case; later runs use fresh pieces.
      const tag = run === 0 ? 'TAG-8841' : `TAG-8841${run}`;
      await seedPiece(h, tag);
      const before = await pieceRow(h, tag);
      const outsBefore = await stockOuts();
      const answers = await releaseTogether([() => sell(tag, h.session), () => sell(tag, h.deepak.session)]);
      const { winner, losers } = expectExactlyOne(answers);
      expect(losers).toEqual([refused(TAKEN(tag))]);
      const after = await pieceRow(h, tag);
      expect(after).toMatchObject({ status: 'billed', sold_at: SERVER_NOW, version: before.version + 1 });
      expect(winner.body).toMatchObject({ ok: true, version: after.version });
      // Only the winner's stock-out, transition row and audit entry exist, and they name it.
      expect(await stockOuts()).toEqual([...outsBefore, winner.body.stockOutId]);
      const { rows } = await h.pool.query('select code from stock_outs where id = $1', [after.stock_out_id]);
      expect(rows[0].code).toBe(winner.body.stockOutId);
      expect(await transitionsOf(h, tag)).toEqual([
        expect.objectContaining({ from_status: 'in_stock', to_status: 'billed', operation: 'stock_out', stock_out_id: after.stock_out_id }),
      ]);
      expect(await stateAuditOf(h, tag)).toHaveLength(1);
      // A later sale changes nothing either: sold_at and the stock-out stay the winner's.
      expect(await sell(tag, h.session)).toEqual(refused(TAKEN(tag)));
      expect(await pieceRow(h, tag)).toEqual(after);
    }
  });

  it('S6 AC3: a piece linked to a lead line still sells to a walk-in; a link reserves nothing', async () => {
    await seedPiece(h, 'TAG-8842');
    const lead = await h.call('createLead', { customerName: 'Meera Iyer', items: [{ name: 'Polki kada', qty: 1 }] }, { session: h.session });
    expect(lead.status).toBe(200);
    await h.pool.query(
      `update lead_items set route_kind = 'stock', route_piece_id = (select id from pieces where shop_id = $1 and tag_no = 'TAG-8842')
        where lead_id = (select id from leads where shop_id = $1 and code = $2)`,
      [h.shop.shopId, lead.body.id],
    );
    expect((await sell('TAG-8842', h.deepak.session)).status).toBe(200);
    expect((await pieceRow(h, 'TAG-8842')).status).toBe('billed');
  });

  it('S6 AC4: "Piece billed by one staff member" carries the tag and version, reaches staff and owner except the seller, and no customer data', async () => {
    await seedPiece(h, 'TAG-8843');
    const res = await sell('TAG-8843', h.deepak.session);
    expect(res.status).toBe(200);
    expect(await outboxOf(h, 'piece.billed', 'TAG-8843')).toEqual([
      {
        entity_type: 'piece',
        entity_id: 'TAG-8843',
        entity_version: res.body.version,
        audience: { channels: ['role:staff', 'role:owner'], exceptUserId: h.deepak.id },
        payload: {},
      },
    ]);
  });

  it('S6 AC5: of 20 parallel sales of one piece, 1 succeeds and 19 get "already taken"', async () => {
    await seedPiece(h, 'TAG-8844');
    const calls = Array.from({ length: 20 }, (_, i) => () => sell('TAG-8844', i % 2 === 0 ? h.session : h.deepak.session));
    const { losers } = expectExactlyOne(await releaseTogether(calls));
    expect(losers).toEqual(Array.from({ length: 19 }, () => refused(TAKEN('TAG-8844'))));
    expect(await transitionsOf(h, 'TAG-8844')).toHaveLength(1);
    expect(await outboxOf(h, 'piece.billed', 'TAG-8844')).toHaveLength(1);
    expect(h.logged).toEqual([]);
  });

  it('A4 (BR-22-6, EP-25-S11): a piece with an open edit proposal stays sellable and the sale voids the proposal', async () => {
    const id = await seedPiece(h, 'TAG-8845');
    await h.pool.query(
      `insert into piece_edits (shop_id, code, piece_id, field, before_units, after_units, status)
       values ($1, 'ED-8845', $2, 'grossG', 486500, 486100, 'token_sent')`,
      [h.shop.shopId, id],
    );
    expect((await sell('TAG-8845', h.session)).status).toBe(200);
    const { rows } = await h.pool.query(`select status, void_reason from piece_edits where shop_id = $1 and code = 'ED-8845'`, [
      h.shop.shopId,
    ]);
    expect(rows[0]).toEqual({ status: 'void', void_reason: 'sold' });
  });
});
