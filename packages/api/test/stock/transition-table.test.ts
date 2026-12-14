/**
 * The six-state transition table on the server (EP-22-S2): the transition module refuses any move
 * outside the shared table before writing, sets the state fields, writes one transition row per
 * piece and records "Parcel released into stock" once per parcel. Release itself is EP-23; here
 * the fixture movePieceState calls the module as EP-23 will.
 */
import { PIECE_STATES, type PieceState } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { mutableClock } from '../support/test-clock.js';
import {
  outboxOf,
  pieceRow,
  refused,
  type StockHarness,
  seedDraftParcel,
  seedPiece,
  startStockHarness,
  transitionsOf,
} from './stock-test-helpers.js';

const ALLOWED = new Set([
  'draft>with_owner',
  'draft>in_stock',
  'draft>stopped',
  'with_owner>in_stock',
  'with_owner>draft',
  'with_owner>scrapped',
  'with_owner>stopped',
  'in_stock>billed',
  'in_stock>scrapped',
  'in_stock>with_owner',
  'in_stock>stopped',
  'in_stock>on_approval',
  'on_approval>in_stock',
  'on_approval>billed',
]);

describeDb('the piece transition table (EP-22-S2)', () => {
  let h: StockHarness;
  const clock = mutableClock(SERVER_NOW);
  beforeAll(async () => {
    h = await startStockHarness({ clock });
  });
  afterAll(async () => {
    await h?.close();
  });
  const move = (pieceIds: string[], to: PieceState, extra: Record<string, unknown> = {}) =>
    h.call('movePieceState', { pieceIds, to, operation: 'test_move', ...extra }, { session: h.session });

  it('S2 AC1: the server allows exactly the table, both ways, and a stopped piece only back to its prevStatus', async () => {
    let n = 0;
    for (const from of PIECE_STATES) {
      for (const to of PIECE_STATES) {
        n += 1;
        const tag = `TAG-T${n}`;
        await seedPiece(h, tag, { status: from, prevStatus: from === 'stopped' ? 'in_stock' : null });
        const before = await pieceRow(h, tag);
        const res = await move([tag], to);
        const ok = from === 'stopped' ? to === 'in_stock' : ALLOWED.has(`${from}>${to}`);
        expect(res.status, `${from} -> ${to}: ${JSON.stringify(res.body)}`).toBe(ok ? 200 : 422);
        const after = await pieceRow(h, tag);
        expect(after.status).toBe(ok ? to : from);
        expect(after.version).toBe(ok ? before.version + 1 : before.version);
        expect(await transitionsOf(h, tag)).toHaveLength(ok ? 1 : 0);
      }
    }
    // A stopped piece that came from draft goes back to draft, not to stock.
    await seedPiece(h, 'TAG-T-SD', { status: 'stopped', prevStatus: 'draft' });
    expect(await move(['TAG-T-SD'], 'in_stock')).toEqual(refused('This piece is stopped. Only the owner can start it again.'));
    expect((await move(['TAG-T-SD'], 'draft')).status).toBe(200);
    expect(await pieceRow(h, 'TAG-T-SD')).toMatchObject({ status: 'draft', prev_status: null, in_stock_at: null });
  });

  it('S2 AC2: TAG-8841 in stock to draft is refused with the sentence and nothing is stored (EP-27-S4 allows with_owner)', async () => {
    await seedPiece(h, 'TAG-8841');
    const before = await pieceRow(h, 'TAG-8841');
    expect(await move(['TAG-8841'], 'draft')).toEqual(refused('TAG-8841 cannot go from In stock to Draft.'));
    expect(await pieceRow(h, 'TAG-8841')).toEqual(before);
    expect(await transitionsOf(h, 'TAG-8841')).toEqual([]);
  });

  it('S2 AC3: the 9 drafts of BATCH-2026-043 go into stock with the server time, 9 rows and one "Parcel released into stock"', async () => {
    const { tags } = await seedDraftParcel(h, 'BATCH-2026-043', 9, 9301);
    const res = await move(tags, 'in_stock', { operation: 'parcel_release' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    for (const tag of tags) {
      const row = await pieceRow(h, tag);
      expect(row).toMatchObject({ status: 'in_stock', prev_status: null, in_stock_at: SERVER_NOW });
      expect((res.body.versions as Record<string, number>)[tag]).toBe(row.version);
      expect(await transitionsOf(h, tag)).toEqual([
        expect.objectContaining({ from_status: 'draft', to_status: 'in_stock', operation: 'parcel_release', at: SERVER_NOW }),
      ]);
    }
    const { rows } = await h.pool.query('select version from parcels where shop_id = $1 and code = $2', [h.shop.shopId, 'BATCH-2026-043']);
    expect(await outboxOf(h, 'parcel.released')).toEqual([
      expect.objectContaining({
        entity_type: 'parcel',
        entity_id: 'BATCH-2026-043',
        entity_version: rows[0].version,
        audience: { channels: ['role:staff', 'role:owner'] },
      }),
    ]);
  });

  it('S2 AC3: a piece with no parcel enters stock with no parcel event (FU-EP22-05), and one refused piece refuses the whole call', async () => {
    await seedPiece(h, 'TAG-T-WO', { status: 'with_owner' });
    await seedPiece(h, 'TAG-T-IS');
    expect(await move(['TAG-T-WO', 'TAG-T-IS'], 'in_stock')).toEqual(refused('TAG-T-IS cannot go from In stock to In stock.'));
    expect((await pieceRow(h, 'TAG-T-WO')).status).toBe('with_owner');
    const released = (await outboxOf(h, 'parcel.released')).length;
    expect((await move(['TAG-T-WO'], 'in_stock')).status).toBe(200);
    expect(await outboxOf(h, 'parcel.released')).toHaveLength(released);
  });

  it('S2 AC4: version 4 against stored version 5 is the conflict and the piece is unchanged', async () => {
    await seedPiece(h, 'TAG-T-V');
    await h.pool.query(`update pieces set note = 'touch' where shop_id = $1 and tag_no = 'TAG-T-V'`, [h.shop.shopId]);
    await h.pool.query(`update pieces set note = 'touch again' where shop_id = $1 and tag_no = 'TAG-T-V'`, [h.shop.shopId]);
    await h.pool.query(`update pieces set note = 'and again' where shop_id = $1 and tag_no = 'TAG-T-V'`, [h.shop.shopId]);
    const before = await pieceRow(h, 'TAG-T-V');
    expect(before.version).toBe(5);
    const res = await move(['TAG-T-V'], 'stopped', { versions: { 'TAG-T-V': 4 }, reason: 'Clasp loose' });
    expect([res.status, res.body.code]).toEqual([409, 'conflict']);
    expect(await pieceRow(h, 'TAG-T-V')).toEqual(before);
    expect(await transitionsOf(h, 'TAG-T-V')).toEqual([]);
    expect((await move(['TAG-T-V'], 'stopped', { versions: { 'TAG-T-V': 5 }, reason: 'Clasp loose' })).status).toBe(200);
  });

  it('S2 rule: prevStatus is set on entering stopped and cleared on leaving; in_stock_at is kept on return (S8 AC4)', async () => {
    const inStockAt = new Date('2026-10-01T05:00:00Z');
    await seedPiece(h, 'TAG-T-P', { inStockAt });
    expect((await move(['TAG-T-P'], 'stopped', { reason: 'Stone loose' })).status).toBe(200);
    expect(await pieceRow(h, 'TAG-T-P')).toMatchObject({ status: 'stopped', prev_status: 'in_stock', in_stock_at: inStockAt });
    clock.advance(60_000);
    expect((await move(['TAG-T-P'], 'in_stock', { reason: 'Stone reset' })).status).toBe(200);
    clock.set(SERVER_NOW);
    expect(await pieceRow(h, 'TAG-T-P')).toMatchObject({ status: 'in_stock', prev_status: null, in_stock_at: inStockAt });
    expect((await transitionsOf(h, 'TAG-T-P')).map((t) => [t.from_status, t.to_status, t.prev_status, t.reason])).toEqual([
      ['in_stock', 'stopped', 'in_stock', 'Stone loose'],
      ['stopped', 'in_stock', 'in_stock', 'Stone reset'],
    ]);
  });

  it('S1 AC6: no transition changes the location', async () => {
    await seedPiece(h, 'TAG-T-L', { status: 'draft' });
    const { location_id } = await pieceRow(h, 'TAG-T-L');
    expect(location_id).toBe(h.shop.locationId);
    for (const to of ['in_stock', 'stopped', 'in_stock', 'scrapped'] as const) expect((await move(['TAG-T-L'], to)).status).toBe(200);
    expect((await pieceRow(h, 'TAG-T-L')).location_id).toBe(location_id);
  });
});
