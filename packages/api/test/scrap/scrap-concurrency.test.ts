/**
 * Scrap decision races (EP-27-S6, S7): of several decisions on one request one commits and every
 * other is refused with "This request is already decided." and writes nothing. Two different
 * pieces scrapped at once both succeed and the pool sums both. A scrap racing a pool posting (a
 * job's gold issue, an adjustment) finishes without a deadlock. The pool ledger equals the
 * balance after every scenario.
 */
import { SCRAP_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { checkPoolConsistency } from '../../src/pool/pool-consistency.js';
import { addKarigar, describeDb } from '../db/db-test-helpers.js';
import { addPurity } from '../reference/reference-test-helpers.js';
import type { StockOutHarness } from '../stock/stock-out-test-helpers.js';
import { outboxOf, pieceRow, refused, transitionsOf } from '../stock/stock-test-helpers.js';
import { expectExactlyOne, releaseTogether } from '../support/concurrency.js';
import {
  declineOn,
  NET_UNITS,
  ownerScrapOn,
  parkedWithRequest,
  POOL_UNITS,
  poolUnits,
  recoveredEntries,
  scrapRows,
  startScrapHarness,
} from './scrap-test-helpers.js';
const alreadyDecided = refused(SCRAP_MESSAGES.alreadyDecided);
describeDb('scrap decision races (EP-27-S6, S7)', () => {
  let h: StockOutHarness;
  let expectedPool = POOL_UNITS;
  beforeAll(async () => {
    h = await startScrapHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const consistent = async () => {
    expect(await poolUnits(h)).toBe(expectedPool);
    expect(await checkPoolConsistency(h.pool, h.shop)).toEqual({ balanceUnits: expectedPool, ledgerUnits: expectedPool, ok: true });
  };
  it('20 owners scrap SR-101 at once: one 200, nineteen "already decided", one recovered entry, the pool +78.4000 g once, one transition, one piece.scrapped', async () => {
    await parkedWithRequest(h, 'SR-101', 'TAG-7701');
    const results = await releaseTogether(Array.from({ length: 20 }, () => () => ownerScrapOn(h, 'SR-101')));
    const { winner, losers } = expectExactlyOne(results);
    expect(winner.body).toEqual({ ok: true });
    expect(losers).toHaveLength(19);
    for (const loser of losers) expect(loser).toEqual(alreadyDecided);
    expect(await recoveredEntries(h)).toEqual([expect.objectContaining({ delta_units: NET_UNITS, ref_id: 'TAG-7701', ref_type: 'piece' })]);
    expectedPool += NET_UNITS;
    expect(expectedPool).toBe(8_909_800);
    await consistent();
    expect(await transitionsOf(h, 'TAG-7701')).toHaveLength(1);
    expect(await outboxOf(h, 'piece.scrapped', 'TAG-7701')).toHaveLength(1);
    expect(await outboxOf(h, 'metal_pool.changed')).toHaveLength(1);
    expect((await pieceRow(h, 'TAG-7701')).status).toBe('scrapped');
    expect((await scrapRows(h, 'TAG-7701'))[0]).toMatchObject({ status: 'scrapped', pool_entry_code: (await recoveredEntries(h))[0].code });
  });
  it('a scrap and a decline of one request at once: one wins, the other is refused, the state follows the winner (10 rounds)', async () => {
    for (let round = 1; round <= 10; round += 1) {
      const tag = `TAG-78${String(round).padStart(2, '0')}`;
      const code = `SR-2${String(round).padStart(2, '0')}`;
      await parkedWithRequest(h, code, tag);
      const before = (await recoveredEntries(h)).length;
      const { winner, losers } = expectExactlyOne(await releaseTogether([() => ownerScrapOn(h, code), () => declineOn(h, code)]));
      expect(winner.body).toEqual({ ok: true });
      expect(losers).toEqual([alreadyDecided]);
      const [request] = await scrapRows(h, tag);
      const piece = await pieceRow(h, tag);
      expect(await transitionsOf(h, tag)).toHaveLength(1);
      if (request.status === 'scrapped') {
        expect(piece.status).toBe('scrapped');
        expect(request.pool_entry_code).not.toBeNull();
        expect((await recoveredEntries(h)).length).toBe(before + 1);
        expect(await outboxOf(h, 'piece.scrapped', tag)).toHaveLength(1);
        expectedPool += NET_UNITS;
      } else {
        expect(request.status).toBe('declined');
        expect(piece.status).toBe('in_stock');
        expect(request.pool_entry_code).toBeNull();
        expect((await recoveredEntries(h)).length).toBe(before);
        expect(await outboxOf(h, 'piece.scrapped', tag)).toEqual([]);
      }
      expect(request.decided_by_id).toBe(h.ownerId);
      await consistent();
    }
  });
  it('two different pieces scrapped at once both succeed and the pool sums both', async () => {
    await parkedWithRequest(h, 'SR-301', 'TAG-7901');
    await parkedWithRequest(h, 'SR-302', 'TAG-7902');
    const results = await releaseTogether([() => ownerScrapOn(h, 'SR-301'), () => ownerScrapOn(h, 'SR-302')]);
    expect(results).toEqual([
      { status: 200, body: { ok: true } },
      { status: 200, body: { ok: true } },
    ]);
    expectedPool += 2 * NET_UNITS;
    await consistent();
    const codes = (await scrapRows(h)).filter((r) => ['SR-301', 'SR-302'].includes(r.code)).map((r) => r.pool_entry_code);
    expect(new Set(codes).size).toBe(2);
    expect(codes).not.toContain(null);
  });
  it('a scrap racing a job\'s gold issue and a pool adjustment finishes without a deadlock and the pool sums all three (5 rounds)', async () => {
    await addKarigar(h.pool, h.shop, 'KG-91');
    await addPurity(h.pool, h.shop, { code: 'PUR-901', label: '22K', fineness: 916 });
    const send = {
      title: 'Race haram',
      brief: 'Race brief',
      qty: 1,
      purityId: 'PUR-901',
      targetGrossG: '10.0000',
      targetNetG: '9.0000',
      toleranceG: '0.1000',
      karigarId: 'KG-91',
      dueDate: '2026-11-28',
      goldIssuedG: '10.0700',
    };
    for (let round = 1; round <= 5; round += 1) {
      const code = `SR-4${String(round).padStart(2, '0')}`;
      await parkedWithRequest(h, code, `TAG-79${String(10 + round)}`);
      const results = await releaseTogether([
        () => ownerScrapOn(h, code),
        () => h.call('createOrderCopyAndJob', send, { session: h.session }),
        () => h.call('createAdjustmentEntry', { adjustmentDeltaG: '0.5000', reason: 'Safe recount in the race' }, { session: h.owner }),
      ]);
      expect(results.map((r) => r.status), JSON.stringify(results)).toEqual([200, 200, 200]);
      expectedPool += NET_UNITS - 100_700 + 5_000;
      await consistent();
    }
  });
});
