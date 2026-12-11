/**
 * The journey steps of a lead line in Read Lead Routing: a work order moves from sent through the
 * karigar's steps, handover, its parcel and its pieces, and the lead shows each step as it
 * happens. Built on a real send, accept, start, ready, handover, release and stock-out.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addPiece, describeDb } from '../db/db-test-helpers.js';
import { addParcel } from '../live/live-test-helpers.js';
import { handOverJob } from '../../src/karigar-jobs/hand-over-job.js';
import { asOwnerInTx, type JobShop, jobVersion, newJobShop, sendInput } from '../karigar-jobs/job-api-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { addKindPiece, addLineLead, routeLineToPiece } from './lead-routing-helpers.js';

interface Step {
  key: string;
  state: string;
  at: string | null;
  note: string | null;
}
describeDb('lead line journey (read lead routing steps)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 16 });
  });
  afterAll(async () => {
    await h?.close();
  });
  const ctx = (s: JobShop) => ({ pool: h.pool, shop: s.shop, userId: s.staffId });
  const stepsOf = async (s: JobShop, leadId: string, line = 0): Promise<Step[]> => {
    const res = await h.call('readLeadRouting', { leadId }, { session: s.staff });
    return (res.body.lead as { lines: { route: { steps: Step[] } | null }[] }).lines[line].route?.steps ?? [];
  };
  const keyed = (steps: Step[]) => steps.map((x) => `${x.key}:${x.state}`);
  const move = async (s: JobShop, jobId: string, op: string, extra: Record<string, unknown> = {}) => {
    const res = await h.call(op, { jobId, version: await jobVersion(h, s, jobId), ...extra }, { session: s.staff });
    expect(res.status, op).toBe(200);
  };

  it('follows a work order from sent to sold, one step at a time', async () => {
    const s = await newJobShop(h);
    await addLineLead(ctx(s), 'LD-2026-601', [{ name: 'Kundan Choker' }], 'opened', s.staffId);
    const sent = await h.call('createOrderCopyAndJob', sendInput(s, { leadId: 'LD-2026-601', lineNo: 0 }), { session: s.staff });
    const jobId = sent.body.id as string;

    expect(keyed(await stepsOf(s, 'LD-2026-601'))).toEqual(['sent:done', 'accepted:now', 'on_bench:todo', 'ready:todo', 'handed_over:todo', 'parcel:todo', 'in_stock:todo', 'sold:todo']);

    await move(s, jobId, 'acceptJob', { confirmedDate: '2026-11-26' });
    const accepted = await stepsOf(s, 'LD-2026-601');
    expect(accepted[1]).toMatchObject({ key: 'accepted', state: 'done', note: 'Agreed 26 Nov 2026' });
    expect(accepted[1].at).not.toBeNull();
    expect(accepted[2].state).toBe('now');

    await move(s, jobId, 'startJob');
    await move(s, jobId, 'markJobReady');
    expect(keyed(await stepsOf(s, 'LD-2026-601')).slice(0, 5)).toEqual(['sent:done', 'accepted:done', 'on_bench:done', 'ready:done', 'handed_over:now']);

    const parcelId = await addParcel(h.pool, s.shop, 'PR-0601', s.karigarId);
    await asOwnerInTx(h, s, (tx, c) => handOverJob(tx, c, { jobCode: jobId, parcelCode: 'PR-0601' }));
    const handed = await stepsOf(s, 'LD-2026-601');
    expect(handed.find((x) => x.key === 'handed_over')).toMatchObject({ state: 'done', note: 'Parcel PR-0601' });
    expect(handed.find((x) => x.key === 'parcel')).toMatchObject({ state: 'now' });
    expect(handed.find((x) => x.key === 'parcel')?.note).toMatch(/^PR-0601 · /);

    const job = (await h.pool.query<{ id: string }>('select id from karigar_jobs where shop_id = $1 and code = $2', [s.shop.shopId, jobId])).rows[0];
    const pieceIds: string[] = [];
    for (const n of [0, 1]) {
      const id = await addPiece(h.pool, s.shop, `TAG-601${n}`, { grossUnits: 800_000, stoneUnits: 50_000 });
      await h.pool.query(`update pieces set job_id = $2, parcel_id = $3, status = 'in_stock', in_stock_at = $4 where id = $1`, [id, job.id, parcelId, new Date('2026-12-02T10:00:00Z')]);
      pieceIds.push(id);
    }
    await h.pool.query(`update parcels set status = 'released', stage = 3, released_at = $2 where id = $1`, [parcelId, new Date('2026-12-02T09:00:00Z')]);
    const stocked = await stepsOf(s, 'LD-2026-601');
    expect(stocked.find((x) => x.key === 'parcel')).toMatchObject({ state: 'done', at: '2026-12-02T09:00:00.000Z' });
    expect(stocked.find((x) => x.key === 'in_stock')).toMatchObject({ state: 'done', note: '2 of 2 pieces' });
    expect(stocked.find((x) => x.key === 'sold')).toMatchObject({ state: 'now', note: '0 of 2 pieces' });

    await h.pool.query(`update pieces set status = 'billed', sold_at = $2 where id = any($1::uuid[])`, [pieceIds, new Date('2026-12-05T10:00:00Z')]);
    const sold = await stepsOf(s, 'LD-2026-601');
    expect(sold.every((x) => x.state === 'done')).toBe(true);
    expect(sold.find((x) => x.key === 'sold')).toMatchObject({ at: '2026-12-05T10:00:00.000Z', note: '2 of 2 pieces' });
  });

  it('a cancelled job ends at Cancelled', async () => {
    const s = await newJobShop(h);
    await addLineLead(ctx(s), 'LD-2026-602', [{ name: 'Bangle' }], 'opened', s.staffId);
    const jobId = (await h.call('createOrderCopyAndJob', sendInput(s, { leadId: 'LD-2026-602', lineNo: 0 }), { session: s.staff })).body.id as string;
    await move(s, jobId, 'cancelJob', { reason: 'Customer changed the design' });
    expect(keyed(await stepsOf(s, 'LD-2026-602'))).toEqual(['sent:done', 'cancelled:stopped']);
  });

  it('a line linked to a piece in stock runs linked, in stock, sold', async () => {
    const s = await newJobShop(h);
    await addLineLead(ctx(s), 'LD-2026-603', [{ name: 'Kundan Choker' }], 'opened', s.staffId);
    await routeLineToPiece(ctx(s), 'LD-2026-603', 0, await addKindPiece(ctx(s), 'TAG-6030'));
    expect(keyed(await stepsOf(s, 'LD-2026-603'))).toEqual(['linked:done', 'in_stock:done', 'sold:now']);
    await h.pool.query(`update pieces set status = 'billed', sold_at = $2 where shop_id = $1 and tag_no = 'TAG-6030'`, [s.shop.shopId, new Date('2026-12-05T10:00:00Z')]);
    const steps = await stepsOf(s, 'LD-2026-603');
    expect(steps.every((x) => x.state === 'done')).toBe(true);
    expect(steps[2].at).toBe('2026-12-05T10:00:00.000Z');
  });
});
