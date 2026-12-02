/**
 * EP-24-S14: a raise takes the target's row lock first, so it serialises with a transition in
 * flight: whichever takes the lock first wins and the other sees its state. A raise first refuses
 * the release with the stopped sentence; a release first refuses the raise with "already
 * released"; a sale first makes the piece closed; a mark-ready first is stopped in ready. 50 pairs
 * fired together never leave a released parcel holding a problem raised before the release, and
 * never answer 500. Two raises on one piece both store, and the piece keeps its first state.
 */
import { JOB_MESSAGES, MATCH_MESSAGES, PARCEL_MESSAGES, PROBLEM_MESSAGES } from '@goldsmith/shared';
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { updatePieceState } from '../../src/stock/index.js';
import { describeDb } from '../db/db-test-helpers.js';
import { jobVersion, newJobShop, sendJob } from '../karigar-jobs/job-api-helpers.js';
import { checkAll, PARCEL, pieceStatuses, storedParcel, twelveTagged } from '../match-gate/match-gate-helpers.js';
import { addStaff, newParcelShop, type ParcelShop, refused } from '../parcels/parcel-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { type Answer, releaseTogether } from '../support/concurrency.js';
import { inLockOrder, openCount, pieceState, problemsOf, raise, stockPiece, UNDER } from './problem-test-helpers.js';
describeDb('EP-24-S14 a raise is serialised against a transition in flight', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 12 });
  });
  afterAll(async () => {
    await h?.close();
  });
  /** BATCH-2026-044 exact, every piece checked, ready to release; Deepak Rao is the second staff. */
  const ready = async () => {
    const s = await newParcelShop(h);
    const parcelId = await twelveTagged(h, s);
    await checkAll(h, s, parcelId);
    const deepak = await addStaff(h, s);
    return { s, parcelId, deepak, version: (await storedParcel(h, s)).version };
  };
  const release = (s: ParcelShop, version: number) => h.call('releaseParcel', { parcelId: PARCEL, version }, { session: s.staff });
  const lockParcelRow = (s: ParcelShop) => async (client: pg.PoolClient) => {
    await client.query('select 1 from parcels where shop_id = $1 and code = $2 for update', [s.shop.shopId, PARCEL]);
  };
  const noServerError = (answers: Answer[]) => {
    for (const a of answers) expect([200, 422], JSON.stringify(a.body)).toContain(a.status);
  };
  it('S14 AC1: the raise takes the lock first; the release is refused with the stopped sentence', async () => {
    const { s, parcelId, deepak, version } = await ready();
    const [raised, released] = await inLockOrder(h.pool, lockParcelRow(s), [
      () => raise(h, deepak.session, 'parcel', PARCEL, UNDER),
      () => release(s, version),
    ]);
    expect(raised.status, JSON.stringify(raised.body)).toBe(200);
    expect(released).toEqual(refused(PARCEL_MESSAGES.stopped));
    expect(await storedParcel(h, s)).toMatchObject({ status: 'stopped' });
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('draft'));
  });
  it('S14 AC2: the release takes the lock first; the raise is refused with "already released", and a raise on a released piece then works', async () => {
    const { s, parcelId, deepak, version } = await ready();
    const [released, raised] = await inLockOrder(h.pool, lockParcelRow(s), [
      () => release(s, version),
      () => raise(h, deepak.session, 'parcel', PARCEL, UNDER),
    ]);
    expect(released.status, JSON.stringify(released.body)).toBe(200);
    expect(raised).toEqual(refused(MATCH_MESSAGES.alreadyReleased));
    expect(await problemsOf(h, s.shop)).toEqual([]);
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('in_stock'));
    expect((await raise(h, deepak.session, 'piece', 'TAG-9101', UNDER)).status).toBe(200);
    expect(await pieceState(h, s.shop, 'TAG-9101')).toMatchObject({ status: 'stopped', prev_status: 'in_stock' });
  });
  it('S14 AC3: a sale of TAG-8802 holds the lock and commits first; the raise reads billed and is refused, the sale stands', async () => {
    const s = await newParcelShop(h);
    await stockPiece(h, s.shop, 'TAG-8802');
    const ctx = { by: { id: s.staffId, name: 'Rajesh Verma', role: 'staff' as const }, at: SERVER_NOW, shop: s.shop };
    const [raised] = await inLockOrder(
      h.pool,
      async (client) => {
        await updatePieceState({ client, afterCommit: () => {} }, ctx, { tagNos: ['TAG-8802'], to: 'billed', operation: 'stock_out' });
      },
      [() => raise(h, s.owner, 'piece', 'TAG-8802', UNDER)],
    );
    expect(raised).toEqual(refused(PROBLEM_MESSAGES.closedPiece));
    expect((await pieceState(h, s.shop, 'TAG-8802')).status).toBe('billed');
    expect(await problemsOf(h, s.shop)).toEqual([]);
  });
  it('S14 AC4: "Ready for checking" takes the lock first; the raise stops the job in ready and hand-over is refused', async () => {
    const s = await newJobShop(h);
    const jobId = await sendJob(h, s);
    expect((await h.call('acceptJob', { jobId, version: 1, confirmedDate: '2026-11-26' }, { session: s.karigar })).status).toBe(200);
    expect((await h.call('startJob', { jobId, version: 2 }, { session: s.karigar })).status).toBe(200);
    const version = await jobVersion(h, s, jobId);
    const [ready, raised] = await inLockOrder(
      h.pool,
      async (client) => {
        await client.query('select 1 from karigar_jobs where shop_id = $1 and code = $2 for update', [s.shop.shopId, jobId]);
      },
      [() => h.call('markJobReady', { jobId, version }, { session: s.karigar }), () => raise(h, s.staff, 'job', jobId, UNDER)],
    );
    expect(ready.status, JSON.stringify(ready.body)).toBe(200);
    expect(raised.status, JSON.stringify(raised.body)).toBe(200);
    const { rows } = await h.pool.query('select status, stopped from karigar_jobs where shop_id = $1 and code = $2', [s.shop.shopId, jobId]);
    expect(rows[0]).toEqual({ status: 'ready', stopped: true });
    expect(await h.call('handOver', { jobId, version: await jobVersion(h, s, jobId) }, { session: s.karigar })).toEqual(refused(JOB_MESSAGES.stopped));
  });
  it('S14 AC5: 50 pairs of a raise and a release fired together end in one of the two outcomes, never released with a problem, never 500', async () => {
    const outcomes = { raiseFirst: 0, releaseFirst: 0 };
    for (let pair = 0; pair < 50; pair++) {
      const { s, parcelId, deepak, version } = await ready();
      const [released, raised] = await releaseTogether([() => release(s, version), () => raise(h, deepak.session, 'parcel', PARCEL, UNDER)]);
      noServerError([released, raised]);
      expect([released.status, raised.status].filter((st) => st === 200), `pair ${pair}`).toHaveLength(1);
      const parcel = await storedParcel(h, s);
      if (raised.status === 200) {
        outcomes.raiseFirst += 1;
        expect(released).toEqual(refused(PARCEL_MESSAGES.stopped));
        expect(parcel.status).toBe('stopped');
        expect(await openCount(h, s.shop, 'parcel', PARCEL)).toBe(1);
        expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('draft'));
      } else {
        outcomes.releaseFirst += 1;
        expect(raised).toEqual(refused(MATCH_MESSAGES.alreadyReleased));
        expect(parcel.status).toBe('released');
        expect(await openCount(h, s.shop, 'parcel', PARCEL)).toBe(0);
      }
    }
    expect(outcomes.raiseFirst + outcomes.releaseFirst).toBe(50);
  }, 120_000);
  it('S14 rule: two raises on TAG-8802 at once both store; the piece is stopped once and keeps prevStatus in_stock', async () => {
    const s = await newParcelShop(h);
    await stockPiece(h, s.shop, 'TAG-8802');
    const answers = await releaseTogether([
      () => raise(h, s.staff, 'piece', 'TAG-8802', UNDER),
      () => raise(h, s.owner, 'piece', 'TAG-8802', 'Clasp is loose as well'),
    ]);
    for (const a of answers) expect(a.status, JSON.stringify(a.body)).toBe(200);
    expect(new Set(answers.map((a) => a.body.id)).size).toBe(2);
    expect(await openCount(h, s.shop, 'piece', 'TAG-8802')).toBe(2);
    expect(await pieceState(h, s.shop, 'TAG-8802')).toMatchObject({ status: 'stopped', prev_status: 'in_stock' });
    const { rows } = await h.pool.query<{ n: number }>(
      `select count(*)::int as n from piece_state_transitions t join pieces p on p.id = t.piece_id where p.shop_id = $1 and p.tag_no = 'TAG-8802'`,
      [s.shop.shopId],
    );
    expect(rows[0].n).toBe(1);
  });
});
