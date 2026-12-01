/**
 * Cancel a job (EP-19-S11, decision 2a): only a job in sent can be cancelled; its issued gold less
 * earlier returns goes back to the pool in one `returned` entry with cause job_cancelled, which a
 * unique index allows once per job. Accepted, on the bench and ready are refused, as are a
 * handed-over job, a second cancel, a short reason and a karigar caller.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb, expectPgError } from '../db/db-test-helpers.js';
import { addLedgerEntry, poolBalance } from '../pool/pool-api-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { jobAudits, type JobShop, jobVersion, newJobShop, sendJob } from './job-api-helpers.js';

const REASON = 'Customer changed the design';
const refused = (message: string) => ({ status: 422, body: { code: 'rule_refused', message } });

describeDb('EP-19-S11 cancel a job and return the gold', () => {
  let h: Harness;

  beforeAll(async () => {
    h = await startHarness({ production: true });
  });

  afterAll(async () => {
    await h?.close();
  });

  const cancel = async (s: JobShop, jobId: string, over: Record<string, unknown> = {}, session = s.staff) =>
    h.call('cancelJob', { jobId, version: await jobVersion(h, s, jobId), reason: REASON, ...over }, { session });
  const cancelReturns = async (s: JobShop) =>
    (
      await h.pool.query<{ code: string; delta_units: number; ref_id: string; note: string }>(
        `select code, delta_units, ref_id, note from pool_entries where shop_id = $1 and cause = 'job_cancelled' order by code`,
        [s.shop.shopId],
      )
    ).rows;
  const cancelledAt = async (s: JobShop, jobId: string) =>
    (await h.pool.query<{ cancelled_at: Date | null }>('select cancelled_at from karigar_jobs where shop_id = $1 and code = $2', [s.shop.shopId, jobId]))
      .rows[0].cancelled_at;

  it('AC1: Rajesh cancels MO in sent with 162.4000 g issued; +162.4000 g returns to the pool against the job', async () => {
    const s = await newJobShop(h);
    const jobId = await sendJob(h, s);
    expect(await poolBalance(h.pool, s.shop)).toBe(6_501_800);
    expect(await cancel(s, jobId)).toEqual({ status: 200, body: { ok: true } });
    expect(await cancelledAt(s, jobId)).toEqual(new Date('2026-11-21T10:00:00.000Z'));
    expect(await cancelReturns(s)).toEqual([
      { code: expect.any(String), delta_units: 1_624_000, ref_id: jobId, note: `Returned on cancelling job ${jobId}` },
    ]);
    expect(await poolBalance(h.pool, s.shop)).toBe(8_125_800);
    const audit = (await jobAudits(h, s)).filter((a) => a.kind === 'job_cancelled');
    expect(audit).toEqual([
      expect.objectContaining({
        entity_id: jobId,
        actor_name: 'Rajesh Verma',
        // The audit writer keeps changed fields only, with null where a side has none.
        before_value: { status: 'sent', cancelledAt: null, returnedG: null },
        after_value: { status: null, cancelledAt: '2026-11-21T10:00:00.000Z', returnedG: 1_624_000 },
      }),
    ]);
    const reason = await h.pool.query<{ reason: string }>(`select reason from audit_entries where shop_id = $1 and kind = 'job_cancelled'`, [
      s.shop.shopId,
    ]);
    expect(reason.rows[0].reason).toBe(REASON);
    // The job reads as cancelled and no longer holds gold with the karigar or counts as open.
    const read = await h.call('readJob', { jobId }, { session: s.staff });
    expect(read.body.job).toMatchObject({ status: 'sent', cancelledAt: '2026-11-21T10:00:00.000Z', overdueDays: 0, version: 2 });
    const gold = await h.call('readGoldWithKarigar', { karigarId: s.karigarCode }, { session: s.owner });
    expect(gold.status).toBe(200);
    expect(JSON.stringify(gold.body)).not.toContain(jobId);
    expect((await h.call('readJobTracker', {}, { session: s.staff })).body.total).toBe(0);
  });

  it('AC1 rule: earlier returns are left out of the cancel return', async () => {
    const s = await newJobShop(h);
    const jobId = await sendJob(h, s);
    // A code past the counter's next value: nextCode keeps its own counter per shop.
    await addLedgerEntry(h.pool, s.shop, { kind: 'returned', deltaUnits: 20_000, refType: 'job', refId: jobId, code: 'PL-901' });
    expect(await cancel(s, jobId)).toEqual({ status: 200, body: { ok: true } });
    expect((await cancelReturns(s)).map((e) => e.delta_units)).toEqual([1_604_000]);
  });

  it('AC1 rule: a cancelled job no longer blocks deactivating its karigar, and cannot be moved', async () => {
    const s = await newJobShop(h);
    const jobId = await sendJob(h, s);
    await cancel(s, jobId);
    expect(await h.call('acceptJob', { jobId, version: 2, confirmedDate: '2026-11-26' }, { session: s.karigar })).toEqual(
      refused('This job was cancelled.'),
    );
    const version = (await h.pool.query<{ version: number }>('select version from karigars where id = $1', [s.karigarId])).rows[0].version;
    const res = await h.call('updateKarigarStatus', { karigarId: s.karigarCode, version, status: 'deactivated' }, { session: s.owner });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });

  it('AC2: a second cancel is refused and posts no second return', async () => {
    const s = await newJobShop(h);
    const jobId = await sendJob(h, s);
    await cancel(s, jobId);
    const balance = await poolBalance(h.pool, s.shop);
    expect(await cancel(s, jobId)).toEqual(refused('This job is already cancelled.'));
    expect(await cancelReturns(s)).toHaveLength(1);
    expect(await poolBalance(h.pool, s.shop)).toBe(balance);
  });

  it('AC2 rule: the unique index refuses a second cancel return for the same job', async () => {
    const s = await newJobShop(h);
    const jobId = await sendJob(h, s);
    await cancel(s, jobId);
    const pool = await h.pool.query<{ id: string }>('select id from metal_pools where shop_id = $1', [s.shop.shopId]);
    await expectPgError(
      h.pool.query(
        `insert into pool_entries (shop_id, location_id, metal_pool_id, code, at, kind, delta_units, ref_type, ref_id, cause, actor_name)
         values ($1, $2, $3, 'PL-999', now(), 'returned', 10, 'job', $4, 'job_cancelled', 'Test')`,
        [s.shop.shopId, s.shop.locationId, pool.rows[0].id, jobId],
      ),
      '23505',
    );
  });

  it('AC3: a handed-over job cannot be cancelled and nothing changes', async () => {
    const s = await newJobShop(h);
    const jobId = await sendJob(h, s);
    await h.pool.query(`update karigar_jobs set status = 'handed_over' where shop_id = $1 and code = $2`, [s.shop.shopId, jobId]);
    const balance = await poolBalance(h.pool, s.shop);
    expect(await cancel(s, jobId)).toEqual(refused('A job that has been handed over cannot be cancelled.'));
    expect(await cancelledAt(s, jobId)).toBeNull();
    expect(await poolBalance(h.pool, s.shop)).toBe(balance);
  });

  it('AC4 (decision 2a): accepted, on the bench and ready are refused and nothing changes', async () => {
    const s = await newJobShop(h);
    const jobId = await sendJob(h, s);
    const balance = await poolBalance(h.pool, s.shop);
    const steps: Array<[string, Record<string, unknown>]> = [
      ['acceptJob', { confirmedDate: '2026-11-26' }],
      ['startJob', {}],
      ['markJobReady', {}],
    ];
    for (const [op, extra] of steps) {
      const moved = await h.call(op, { jobId, version: await jobVersion(h, s, jobId), ...extra }, { session: s.karigar });
      expect(moved.status).toBe(200);
      expect(await cancel(s, jobId)).toEqual(refused('A job the karigar has accepted cannot be cancelled.'));
    }
    expect(await cancelledAt(s, jobId)).toBeNull();
    expect(await cancelReturns(s)).toEqual([]);
    expect(await poolBalance(h.pool, s.shop)).toBe(balance);
    expect((await jobAudits(h, s)).map((a) => a.kind)).not.toContain('job_cancelled');
  });

  it('AC5: a reason under 3 characters is a validation on reason; a karigar is refused; nothing changes', async () => {
    const s = await newJobShop(h);
    const jobId = await sendJob(h, s);
    const balance = await poolBalance(h.pool, s.shop);
    expect(await cancel(s, jobId, { reason: ' No ' })).toMatchObject({ status: 400, body: { code: 'validation', field: 'reason' } });
    expect(await cancel(s, jobId, {}, s.karigar)).toEqual({
      status: 403,
      body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' },
    });
    expect(await cancelledAt(s, jobId)).toBeNull();
    expect(await poolBalance(h.pool, s.shop)).toBe(balance);
  });

  it('rule: a version the job has moved past is a conflict; an unknown job is not_found', async () => {
    const s = await newJobShop(h);
    const jobId = await sendJob(h, s);
    expect((await cancel(s, jobId, { version: 7 })).body).toMatchObject({ code: 'conflict' });
    expect(await cancelledAt(s, jobId)).toBeNull();
    expect((await h.call('cancelJob', { jobId: 'MO-2026-404', version: 1, reason: REASON }, { session: s.owner })).body).toMatchObject({
      code: 'not_found',
    });
  });
});
