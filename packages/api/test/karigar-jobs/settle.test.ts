/**
 * Settle a job when its parcel is released (EP-19-S12, decision 4a): reconciliation B, per job.
 * settleJob is internal and runs here through a test caller in a transaction of its own, as the
 * EP-23 release will call it. Read Job settlement is owner only.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { settleJob } from '../../src/karigar-jobs/settle-job.js';
import { addPiece, describeDb } from '../db/db-test-helpers.js';
import { addLedgerEntry } from '../pool/pool-api-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { asOwnerInTx, handedOverJob, jobAudits, type JobShop, newJobShop, sendJob, settleAsOwner } from './job-api-helpers.js';

interface SettlementRow {
  issued_units: number;
  net_returned_units: number;
  loss_units: number;
  allowance_bp: number;
  allowed_loss_units: number;
  flagged: boolean;
  settled_by_name: string;
}

describeDb('EP-19-S12 settle a job when its parcel is released', () => {
  let h: Harness;

  beforeAll(async () => {
    h = await startHarness({ production: true });
  });

  afterAll(async () => {
    await h?.close();
  });

  const settlements = async (s: JobShop) =>
    (
      await h.pool.query<SettlementRow>(
        `select issued_units, net_returned_units, loss_units, allowance_bp, allowed_loss_units, flagged, settled_by_name
           from job_settlements where shop_id = $1`,
        [s.shop.shopId],
      )
    ).rows;
  const settledAt = async (s: JobShop, jobId: string) =>
    (await h.pool.query<{ settled_at: Date | null }>('select settled_at from karigar_jobs where shop_id = $1 and code = $2', [s.shop.shopId, jobId]))
      .rows[0].settled_at;

  it('AC1: 162.4000 g issued, 160.9000 g net back at 0.7% stores 1624000 / 1609000 / 15000 / 11368, flagged', async () => {
    const s = await newJobShop(h);
    // Two pieces in the parcel: 80.0000 g and 80.9000 g net.
    const jobId = await handedOverJob(h, s, 'BATCH-2026-701', [800_000, 809_000]);
    const figures = await settleAsOwner(h, s, jobId);
    expect(figures).toMatchObject({ lossUnits: 15_000, allowedLossUnits: 11_368, flagged: true });
    expect(await settlements(s)).toEqual([
      {
        issued_units: 1_624_000,
        net_returned_units: 1_609_000,
        loss_units: 15_000,
        allowance_bp: 70,
        allowed_loss_units: 11_368,
        flagged: true,
        settled_by_name: 'Sanjay Seth',
      },
    ]);
    expect(await settledAt(s, jobId)).toEqual(new Date('2026-11-21T10:00:00.000Z'));
    expect(await h.call('readJobSettlement', { jobId }, { session: s.owner })).toEqual({
      status: 200,
      body: {
        ok: true,
        settlement: {
          jobId,
          issuedG: '162.4000',
          returnedG: '0.0000',
          netReturnedG: '160.9000',
          lossG: '1.5000',
          allowedLossG: '1.1368',
          allowanceBp: 70,
          flagged: true,
          settledAt: '2026-11-21T10:00:00.000Z',
        },
      },
    });
    const audit = (await jobAudits(h, s)).filter((a) => a.kind === 'job_settled');
    expect(audit).toEqual([
      expect.objectContaining({
        entity_id: jobId,
        actor_name: 'Sanjay Seth',
        before_value: expect.objectContaining({ settledAt: null }),
        after_value: {
          settledAt: '2026-11-21T10:00:00.000Z',
          issuedG: 1_624_000,
          returnedG: 0,
          netReturnedG: 1_609_000,
          lossG: 15_000,
          allowedLossG: 11_368,
          allowanceBp: 70,
          flagged: true,
        },
      }),
    ]);
  });

  it('AC2: 161.5000 g net back is a 0.9000 g loss, within 1.1368 g, not flagged', async () => {
    const s = await newJobShop(h);
    const jobId = await handedOverJob(h, s, 'BATCH-2026-702', [1_615_000]);
    await settleAsOwner(h, s, jobId);
    expect(await settlements(s)).toEqual([expect.objectContaining({ loss_units: 9_000, allowed_loss_units: 11_368, flagged: false })]);
  });

  it('AC3: a 2.0000 g return before release is taken off issued first; a negative loss is stored and not flagged', async () => {
    const s = await newJobShop(h);
    const jobId = await handedOverJob(h, s, 'BATCH-2026-703', [1_609_000]);
    await addLedgerEntry(h.pool, s.shop, { kind: 'returned', deltaUnits: 20_000, refType: 'job', refId: jobId });
    // A piece of the job that is not in its parcel does not count.
    const stray = await addPiece(h.pool, s.shop, 'TAG-7039', { grossUnits: 500_000, stoneUnits: 0 });
    await h.pool.query('update pieces set job_id = (select id from karigar_jobs where shop_id = $1 and code = $2) where id = $3', [
      s.shop.shopId,
      jobId,
      stray,
    ]);
    await settleAsOwner(h, s, jobId);
    // Net issued 162.4000 − 2.0000 = 160.4000 g; allowed 160.4000 × 0.7% = 1.1228 g; loss 160.4000 − 160.9000 = −0.5000 g.
    expect(await settlements(s)).toEqual([
      expect.objectContaining({ issued_units: 1_624_000, net_returned_units: 1_609_000, loss_units: -5_000, allowed_loss_units: 11_228, flagged: false }),
    ]);
    expect((await h.call('readJobSettlement', { jobId }, { session: s.owner })).body.settlement).toMatchObject({
      returnedG: '2.0000',
      lossG: '-0.5000',
      allowedLossG: '1.1228',
      flagged: false,
    });
  });

  it('AC4: a second settle is refused and nothing changes', async () => {
    const s = await newJobShop(h);
    const jobId = await handedOverJob(h, s, 'BATCH-2026-704', [1_609_000]);
    await settleAsOwner(h, s, jobId);
    const before = await settlements(s);
    await expect(settleAsOwner(h, s, jobId)).rejects.toThrow('This job is already settled.');
    expect(await settlements(s)).toEqual(before);
    expect((await jobAudits(h, s)).filter((a) => a.kind === 'job_settled')).toHaveLength(1);
  });

  it('AC5: when the release rolls back after settling, no settlement row exists and settledAt is empty', async () => {
    const s = await newJobShop(h);
    const jobId = await handedOverJob(h, s, 'BATCH-2026-705', [1_609_000]);
    await expect(
      asOwnerInTx(h, s, async (tx, ctx) => {
        await settleJob(tx, ctx, jobId);
        throw new Error('release failed');
      }),
    ).rejects.toThrow('release failed');
    expect(await settlements(s)).toEqual([]);
    expect(await settledAt(s, jobId)).toBeNull();
    expect((await jobAudits(h, s)).map((a) => a.kind)).not.toContain('job_settled');
  });

  it('rule: a job without a parcel cannot be settled', async () => {
    const s = await newJobShop(h);
    const jobId = await sendJob(h, s);
    await expect(settleAsOwner(h, s, jobId)).rejects.toThrow('has no parcel');
    expect(await settlements(s)).toEqual([]);
  });

  it('Read Job settlement: owner only; an unsettled job is not_found', async () => {
    const s = await newJobShop(h);
    const jobId = await handedOverJob(h, s, 'BATCH-2026-706', [1_609_000]);
    expect((await h.call('readJobSettlement', { jobId }, { session: s.owner })).body).toMatchObject({ code: 'not_found' });
    await settleAsOwner(h, s, jobId);
    const forbidden = { status: 403, body: { code: 'forbidden', message: 'Only the owner can see a job settlement.' } };
    expect(await h.call('readJobSettlement', { jobId }, { session: s.staff })).toEqual(forbidden);
    expect((await h.call('readJobSettlement', { jobId }, { session: s.karigar })).status).toBe(403);
  });
});
