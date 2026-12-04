/**
 * Sold and scrapped pieces leave unsent broadcasts (EP-34-S8). The real stockOut operation (Deepak
 * Rao sells) and updatePieceState (a scrap) run against the production app; the removal commits
 * with the sale, bumps the draft's version, writes no audit entry of its own and leaves sent
 * broadcasts and sent showcases as they were. The send still refuses a sold piece left on a draft.
 */
import { BROADCAST_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { updatePieceState } from '../../src/stock/index.js';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { SALE, startStockOutHarness, type StockOutHarness } from '../stock/stock-out-test-helpers.js';
import { addGroup, addStockPiece, broadcastOf, ledgerForOptedIn, recipientsOf, storeBroadcastTemplates } from './broadcast-test-helpers.js';

describeDb('Sold and scrapped pieces leave unsent broadcasts (EP-34-S8)', () => {
  let h: StockOutHarness;
  beforeAll(async () => {
    h = await startStockOutHarness();
    await storeBroadcastTemplates(h, 'approved');
    await addGroup(h, 'Regular', { optedIn: 3, notOptedIn: 0 });
    await ledgerForOptedIn(h);
  }, 60_000);
  afterAll(async () => {
    await h?.close();
  });
  let seq = 0;
  /** Three in-stock pieces and a draft carrying them; returns the draft code and the tags. */
  async function draftWith(audience = 'Regular') {
    const n = ++seq;
    const tags = [`TAG-${n}01`, `TAG-${n}02`, `TAG-${n}03`];
    for (const tag of tags) await addStockPiece(h, { tag });
    const res = await h.call('createBroadcastDraft', { audience, templateId: 'new', pieceIds: tags }, { session: h.session });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return { id: res.body.id as string, tags };
  }
  const draft = async (id: string) => (await h.call('readBroadcastDraft', { broadcastId: id }, { session: h.session })).body;
  const sell = (tags: string[]) => h.call('stockOut', { tagNos: tags, ...SALE }, { session: h.deepak.session });
  const positions = async (id: string) =>
    (
      await h.pool.query<{ tag_no: string; position: number }>(
        `select p.tag_no, bp.position from broadcast_pieces bp join broadcasts b on b.id = bp.broadcast_id join pieces p on p.id = bp.piece_id
          where b.shop_id = $1 and b.code = $2 order by bp.position`,
        [h.shop.shopId, id],
      )
    ).rows;
  const scrap = (tags: string[]) =>
    withTransaction(h.pool, async (client) => {
      await client.query(`update pieces set status = 'with_owner' where shop_id = $1 and tag_no = any($2::text[])`, [h.shop.shopId, tags]);
      await updatePieceState(
        { client, afterCommit: () => {} },
        { by: { id: h.ownerId, name: 'Sanjay Seth', role: 'owner' }, at: SERVER_NOW, shop: h.shop },
        { tagNos: tags, to: 'scrapped', operation: 'scrap_marked' },
      );
    });

  it('AC1, AC5: Deepak sells the first piece; the draft shows two attached, numbered again, with its version bumped, and no audit entry', async () => {
    const d = await draftWith();
    const before = await draft(d.id);
    expect(before.version).toBe(1);
    const auditBefore = (await h.pool.query('select count(*)::int as n from audit_entries where shop_id = $1 and entity_type = $2', [h.shop.shopId, 'broadcast'])).rows[0].n;
    expect((await sell([d.tags[0]])).status).toBe(200);
    const after = await draft(d.id);
    expect((after.pieces as Array<{ id: string }>).map((p) => p.id)).toEqual([d.tags[1], d.tags[2]]);
    expect(after.version).toBe(2);
    expect(await positions(d.id)).toEqual([
      { tag_no: d.tags[1], position: 0 },
      { tag_no: d.tags[2], position: 1 },
    ]);
    const auditAfter = (await h.pool.query('select count(*)::int as n from audit_entries where shop_id = $1 and entity_type = $2', [h.shop.shopId, 'broadcast'])).rows[0].n;
    expect(auditAfter).toBe(auditBefore);
  });

  it('AC1: a piece in the middle leaves the others in order; another draft without it is untouched', async () => {
    const d = await draftWith();
    const other = await draftWith();
    const otherVersion = (await draft(other.id)).version;
    expect((await sell([d.tags[1]])).status).toBe(200);
    expect((await positions(d.id)).map((p) => p.tag_no)).toEqual([d.tags[0], d.tags[2]]);
    expect((await positions(d.id)).map((p) => p.position)).toEqual([0, 1]);
    expect((await draft(other.id)).version).toBe(otherVersion);
    expect(await positions(other.id)).toHaveLength(3);
  });

  it('AC2: a sold piece somehow left on the draft is refused at send, named, and nothing is sent', async () => {
    const d = await draftWith();
    await h.pool.query(`update pieces set status = 'billed' where shop_id = $1 and tag_no = $2`, [h.shop.shopId, d.tags[0]]);
    const version = (await draft(d.id)).version as number;
    const res = await h.call('sendBroadcast', { broadcastId: d.id, version }, { session: h.session, idempotencyKey: `ac2-${d.id}` });
    expect(res).toEqual({ status: 422, body: { code: 'rule_refused', message: BROADCAST_MESSAGES.notInStock(d.tags[0]) } });
    expect((await broadcastOf(h, d.id)).status).toBe('draft');
    expect(await recipientsOf(h, d.id)).toEqual([]);
    const jobs = await h.pool.query(`select count(*)::int as n from pending_jobs where shop_id = $1 and job_name = 'broadcast-send' and run_key like $2`, [h.shop.shopId, `${d.id}%`]);
    expect(jobs.rows[0].n).toBe(0);
  });

  it('AC3: a piece scrapped while the broadcast is scheduled leaves it before it runs', async () => {
    const d = await draftWith();
    const version = (await draft(d.id)).version as number;
    expect((await h.call('scheduleBroadcast', { broadcastId: d.id, version, sendAt: '2026-12-01T18:00' }, { session: h.session })).status).toBe(200);
    expect((await broadcastOf(h, d.id)).status).toBe('scheduled');
    await scrap([d.tags[2]]);
    expect((await positions(d.id)).map((p) => p.tag_no)).toEqual([d.tags[0], d.tags[1]]);
    expect((await broadcastOf(h, d.id)).version).toBe(version + 2);
  });

  it('AC4 server half: a sold piece is no longer listed to attach', async () => {
    await addStockPiece(h, { tag: 'TAG-9901' });
    const listed = async () => ((await h.call('listShareablePieces', { tag: 'TAG-9901' }, { session: h.session })).body.items as Array<{ id: string }>).map((p) => p.id);
    expect(await listed()).toEqual(['TAG-9901']);
    expect((await sell(['TAG-9901'])).status).toBe(200);
    expect(await listed()).toEqual([]);
  });

  it('a sent broadcast and a sent showcase keep their pieces; an unsent showcase loses the piece', async () => {
    const d = await draftWith();
    const [piece] = (await h.pool.query<{ id: string }>('select id from pieces where shop_id = $1 and tag_no = $2', [h.shop.shopId, d.tags[0]])).rows;
    await h.pool.query(`update broadcasts set status = 'sent' where shop_id = $1 and code = $2`, [h.shop.shopId, d.id]);
    const showcase = async (code: string, sentAt: Date | null) => {
      const { rows } = await h.pool.query<{ id: string }>(`insert into showcases (shop_id, code, sent_at) values ($1, $2, $3) returning id`, [h.shop.shopId, `${code}-${d.id}`, sentAt]);
      await h.pool.query(`insert into showcase_pieces (shop_id, showcase_id, piece_id, position) values ($1, $2, $3, 0)`, [h.shop.shopId, rows[0].id, piece.id]);
      return rows[0].id;
    };
    const unsent = await showcase('SC-U', null);
    const sent = await showcase('SC-S', new Date('2026-11-01T00:00:00Z'));
    expect((await sell([d.tags[0]])).status).toBe(200);
    expect(await positions(d.id)).toHaveLength(3);
    const count = async (id: string) => (await h.pool.query('select count(*)::int as n from showcase_pieces where showcase_id = $1', [id])).rows[0].n;
    expect(await count(unsent)).toBe(0);
    expect(await count(sent)).toBe(1);
    const versions = await h.pool.query<{ code: string; version: number }>('select code, version from showcases where id = any($1)', [[unsent, sent]]);
    expect(Object.fromEntries(versions.rows.map((r) => [r.code.slice(0, 4), r.version]))).toEqual({ 'SC-U': 2, 'SC-S': 1 });
  });
});
