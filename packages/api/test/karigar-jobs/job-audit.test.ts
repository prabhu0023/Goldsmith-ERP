/**
 * The audit trail of a job (EP-19-S14): send, accept, start, ready, overdue, hand-over and
 * settlement, and a cancel on another job, each write exactly one entry of their kind in their
 * own transaction, with the actor, before and after and weights as integer units; a write that
 * rolls back writes none. The kinds keep the names the code has (plan: readings).
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { karigarOverdueJob } from '../../src/jobs/handlers/karigar-overdue.js';
import { handOverJob } from '../../src/karigar-jobs/hand-over-job.js';
import { settleJob } from '../../src/karigar-jobs/settle-job.js';
import { addPiece, describeDb } from '../db/db-test-helpers.js';
import { makeScheduler, manualClock } from '../jobs/job-test-helpers.js';
import { addParcel } from '../live/live-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { asOwnerInTx, type JobShop, jobVersion, newJobShop, sendInput, sendJob, settleAsOwner } from './job-api-helpers.js';

const STEP = ['job_accepted', 'job_started', 'job_marked_ready'];

interface Entry {
  kind: string;
  actor_name: string;
  actor_role: string;
  reason: string | null;
  before_value: Record<string, unknown> | null;
  after_value: Record<string, unknown> | null;
}

describeDb('EP-19-S14 order copy and job changes are audited', () => {
  let h: Harness;
  let s: JobShop;
  let jobId: string;

  const entriesOf = async (entityId: string) =>
    (
      await h.pool.query<Entry>(
        `select kind, actor_name, actor_role, reason, before_value, after_value from audit_entries
          where shop_id = $1 and entity_id = $2 order by at, id`,
        [s.shop.shopId, entityId],
      )
    ).rows;
  const auditCount = async () =>
    (await h.pool.query<{ n: number }>('select count(*)::int as n from audit_entries where shop_id = $1', [s.shop.shopId])).rows[0].n;
  const move = async (op: string, extra: Record<string, unknown> = {}) =>
    h.call(op, { jobId, version: await jobVersion(h, s, jobId), ...extra }, { session: s.karigar });

  beforeAll(async () => {
    h = await startHarness({ production: true });
    s = await newJobShop(h);
    jobId = await sendJob(h, s);
  });

  afterAll(async () => {
    await h?.close();
  });

  it('AC1: the send shows actor Rajesh, the karigar, the targets and gold issued 162.4000 g in units', async () => {
    const [sent] = await entriesOf(jobId);
    expect(sent).toMatchObject({
      kind: 'order_copy_job_created',
      actor_name: 'Rajesh Verma',
      actor_role: 'staff',
      before_value: null,
      after_value: expect.objectContaining({
        karigarId: 'KG-LD',
        targetGrossG: 800_000,
        targetNetG: 720_000,
        toleranceG: 5_000,
        goldIssuedG: 1_624_000,
        leadId: null,
      }),
    });
  });

  it('AC2: Lakshmi accepts, starts and marks ready: three entries with her as actor, before and after status and the confirmed date', async () => {
    expect((await move('acceptJob', { confirmedDate: '2026-11-26' })).status).toBe(200);
    expect((await move('startJob')).status).toBe(200);
    expect((await move('markJobReady')).status).toBe(200);
    // The three share the harness clock's time, so they are matched by kind.
    const moves = (await entriesOf(jobId)).filter((e) => e.kind !== 'order_copy_job_created').sort((a, b) => STEP.indexOf(a.kind) - STEP.indexOf(b.kind));
    expect(moves).toEqual([
      expect.objectContaining({
        kind: 'job_accepted',
        actor_name: 'Lakshmi Devi',
        before_value: { status: 'sent', confirmedDate: null },
        after_value: { status: 'accepted', confirmedDate: '2026-11-26' },
      }),
      expect.objectContaining({ kind: 'job_started', actor_name: 'Lakshmi Devi', before_value: { status: 'accepted' }, after_value: { status: 'on_bench' } }),
      expect.objectContaining({ kind: 'job_marked_ready', actor_name: 'Lakshmi Devi', before_value: { status: 'on_bench' }, after_value: { status: 'ready' } }),
    ]);
  });

  it('AC3: the overdue job marks it late as System; the settlement shows its figures in integer units', async () => {
    // 00:05 on 27 Nov 2026 in Asia/Kolkata: one day past the confirmed date.
    await makeScheduler(h.pool, manualClock('2026-11-26T18:35:00Z'), s.shop, [karigarOverdueJob]).tick();
    const parcelId = await addParcel(h.pool, s.shop, 'BATCH-2026-801', s.karigarId);
    await asOwnerInTx(h, s, (tx, ctx) => handOverJob(tx, ctx, { jobCode: jobId, parcelCode: 'BATCH-2026-801' }));
    const pieceId = await addPiece(h.pool, s.shop, 'TAG-8011', { grossUnits: 1_659_000, stoneUnits: 50_000 });
    await h.pool.query(
      'update pieces set job_id = (select id from karigar_jobs where shop_id = $1 and code = $2), parcel_id = $3 where id = $4',
      [s.shop.shopId, jobId, parcelId, pieceId],
    );
    await settleAsOwner(h, s, jobId);
    const entries = await entriesOf(jobId);
    expect(entries.find((e) => e.kind === 'job_marked_overdue')).toMatchObject({ actor_role: 'system', actor_name: 'System (overdue job)' });
    expect(entries.find((e) => e.kind === 'job_settled')).toMatchObject({
      actor_name: 'Sanjay Seth',
      after_value: { issuedG: 1_624_000, returnedG: 0, netReturnedG: 1_609_000, lossG: 15_000, allowedLossG: 11_368, allowanceBp: 70, flagged: true },
    });
  });

  it('AC4: a write that rolls back leaves no entry', async () => {
    const before = await auditCount();
    // Refused by the pool, by the state order, by the version, and a settle whose release rolls back.
    expect((await h.call('createOrderCopyAndJob', sendInput(s, { goldIssuedG: '9000.0000' }), { session: s.staff })).body).toMatchObject({
      code: 'pool_insufficient',
    });
    expect((await move('markJobReady')).status).toBe(422);
    expect((await h.call('cancelJob', { jobId, version: 1, reason: 'Customer changed the design' }, { session: s.staff })).status).toBe(422);
    const other = await sendJob(h, s, { goldIssuedG: '10.0000' });
    const afterSend = await auditCount();
    expect((await h.call('acceptJob', { jobId: other, version: 9, confirmedDate: '2026-11-26' }, { session: s.karigar })).body).toMatchObject({
      code: 'conflict',
    });
    await expect(
      asOwnerInTx(h, s, async (tx, ctx) => {
        await settleJob(tx, ctx, jobId);
        throw new Error('release failed');
      }),
    ).rejects.toThrow();
    expect(afterSend - before).toBe(1);
    expect(await auditCount()).toBe(afterSend);
  });

  it('AC5: each job write in the contract and the internal services wrote exactly one entry of its kind', async () => {
    const other = await sendJob(h, s, { goldIssuedG: '10.0000' });
    expect((await h.call('cancelJob', { jobId: other, version: 1, reason: 'Customer changed the design' }, { session: s.staff })).status).toBe(200);
    const cancelled = await entriesOf(other);
    expect(cancelled.map((e) => e.kind).sort()).toEqual(['job_cancelled', 'order_copy_job_created']);
    expect(cancelled.find((e) => e.kind === 'job_cancelled')).toMatchObject({ actor_name: 'Rajesh Verma', reason: 'Customer changed the design', after_value: expect.objectContaining({ returnedG: 100_000 }) });
    expect((await entriesOf(jobId)).map((e) => e.kind).sort()).toEqual(
      [
        'order_copy_job_created',
        'job_accepted',
        'job_started',
        'job_marked_ready',
        'job_marked_overdue',
        'job_handed_over',
        'job_settled',
      ].sort(),
    );
  });
});
