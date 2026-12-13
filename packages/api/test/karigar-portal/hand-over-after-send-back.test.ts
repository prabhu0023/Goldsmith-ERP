/**
 * EP-20-S7: after the owner sends a parcel back (EP-23, seeded here) the job is on the bench again,
 * and Hand Over puts it back in the same parcel: weighings, QC ticks and draft pieces are deleted
 * and the parcel is reset to stage 1, open, incomplete, in one transaction with the job's move,
 * the audit entries and "Parcel handed over by karigar" for the same parcel code.
 */
import { JOB_MESSAGES } from '@goldsmith/shared';
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addPiece, addStoredFile, describeDb, type TestShop } from '../db/db-test-helpers.js';
import { type LiveHarness, startLiveHarness } from '../live/live-test-helpers.js';
import { addLedgerEntry } from '../pool/pool-api-helpers.js';
import { addPurity } from '../reference/reference-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { type JobShop, jobVersion, makeReady, newJobShop, sendJob } from '../karigar-jobs/job-api-helpers.js';

const refused = (message: string) => ({ status: 422, body: { code: 'rule_refused', message } });

interface SendBack {
  parcelId: string;
  pieceIds: string[];
  tags: string[];
}

/**
 * Seed what EP-23's send-back leaves: the parcel stopped at stage 3 on a mismatch with
 * `resolution` sent_back, two weighings, `pieces` draft pieces (QC ticks on the first three, a
 * photo on the first, the second named for a recheck) and the job back on the bench.
 */
async function seedSendBack(
  pool: pg.Pool,
  shop: TestShop,
  jobCode: string,
  { pieces = 8, tagPrefix = 'TAG-70' }: { pieces?: number; tagPrefix?: string } = {},
): Promise<SendBack> {
  const ids = await pool.query<{ job_id: string; parcel_id: string }>(
    'select id as job_id, parcel_id from karigar_jobs where shop_id = $1 and code = $2',
    [shop.shopId, jobCode],
  );
  const { job_id: jobId, parcel_id: parcelId } = ids.rows[0];
  await pool.query(
    `update parcels set stage = 3, status = 'stopped', resolution = 'sent_back', verdict = 'mismatch',
       gap_net_units = -12000, loss_units = 12000, stopped_at = $3, tag_weight_units = 50, tag_weighed_by_name = 'Rajesh Verma', tag_weighed_at = $3 where shop_id = $1 and id = $2`,
    [shop.shopId, parcelId, new Date('2026-11-20T09:00:00Z')],
  );
  for (const position of [1, 2]) {
    await pool.query(
      `insert into parcel_weighings (shop_id, location_id, parcel_id, position, label, gross_units, stone_units)
       values ($1, $2, $3, $4, $5, 800000, 80000)`,
      [shop.shopId, shop.locationId, parcelId, position, `Tray ${position}`],
    );
  }
  const pieceIds: string[] = [];
  const tags: string[] = [];
  for (let i = 1; i <= pieces; i++) {
    const tag = `${tagPrefix}${i}`;
    const id = await addPiece(pool, shop, tag);
    await pool.query(`update pieces set status = 'draft', parcel_id = $2, job_id = $3 where id = $1`, [id, parcelId, jobId]);
    pieceIds.push(id);
    tags.push(tag);
  }
  for (const [i, pieceId] of pieceIds.slice(0, 3).entries()) {
    await pool.query('insert into parcel_qc_ticks (shop_id, parcel_id, piece_id, position, scale_agrees, hallmark, deductions) values ($1, $2, $3, $4, true, true, true)', [
      shop.shopId,
      parcelId,
      pieceId,
      i + 1,
    ]);
  }
  if (pieceIds.length > 0) {
    const fileId = await addStoredFile(pool, shop, `FILE-2026-${tagPrefix.slice(-2)}001`);
    await pool.query(
      `insert into attachments (shop_id, code, file_id, owner_type, piece_id, role, position, attached_by_name, attached_at)
       values ($1, $2, $3, 'piece', $4, 'photo', 1, 'Rajesh Verma', now())`,
      [shop.shopId, `ATT-${tagPrefix}`, fileId, pieceIds[0]],
    );
  }
  if (pieceIds.length > 1) await pool.query('update parcels set recheck_piece_id = $2 where id = $1', [parcelId, pieceIds[1]]);
  await pool.query(`update karigar_jobs set status = 'on_bench' where id = $1`, [jobId]);
  return { parcelId, pieceIds, tags };
}

describeDb('EP-20-S7 hand over again after a send-back', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });

  const parcelRow = async (s: JobShop, id: string) =>
    (
      await h.pool.query(
        `select code, stage, status, resolution, recheck_piece_id, verdict, gap_net_units, loss_units, stopped_at, arrived_at, version,
                tag_weight_units, tag_weight_scale_id, tag_weighed_by, tag_weighed_by_name, tag_weighed_at
           from parcels where shop_id = $1 and id = $2`,
        [s.shop.shopId, id],
      )
    ).rows[0];
  const jobRow = async (s: JobShop, code: string) =>
    (await h.pool.query('select status, parcel_id, version from karigar_jobs where shop_id = $1 and code = $2', [s.shop.shopId, code])).rows[0];
  const count = async (sql: string, params: unknown[]) => (await h.pool.query<{ n: number }>(sql, params)).rows[0].n;
  /** Everything the reset touches, for "nothing changes". */
  const snapshot = async (s: JobShop, jobCode: string, seeded: SendBack) => ({
    parcel: await parcelRow(s, seeded.parcelId),
    job: await jobRow(s, jobCode),
    parcels: await count('select count(*)::int as n from parcels where shop_id = $1', [s.shop.shopId]),
    pieces: await count('select count(*)::int as n from pieces where parcel_id = $1', [seeded.parcelId]),
    weighings: await count('select count(*)::int as n from parcel_weighings where parcel_id = $1', [seeded.parcelId]),
    ticks: await count('select count(*)::int as n from parcel_qc_ticks where parcel_id = $1', [seeded.parcelId]),
    attachments: await count('select count(*)::int as n from attachments where piece_id = any($1)', [seeded.pieceIds]),
    audits: await count(`select count(*)::int as n from audit_entries where shop_id = $1 and kind = 'parcel_reset_after_send_back'`, [s.shop.shopId]),
  });
  /** A job handed over once (in a new BATCH parcel), then sent back with 8 draft pieces. */
  const sentBackJob = async (s: JobShop, options?: Parameters<typeof seedSendBack>[3]) => {
    const jobId = await sendJob(h, s);
    await makeReady(h, s, jobId);
    const first = await h.call('handOver', { jobId, version: await jobVersion(h, s, jobId) }, { session: s.karigar });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    const parcelCode = first.body.id as string;
    return { jobId, parcelCode, seeded: await seedSendBack(h.pool, s.shop, jobId, options) };
  };
  const handOver = async (s: JobShop, jobId: string, session: string) =>
    h.call('handOver', { jobId, version: await jobVersion(h, s, jobId) }, { session });

  it('S7 AC1: the job is handed_over and the same parcel is back at stage 1, open, incomplete, with no weighings and no QC ticks', async () => {
    const s = await newJobShop(h);
    const { jobId, parcelCode, seeded } = await sentBackJob(s);
    const res = await handOver(s, jobId, s.karigar);
    expect(res, JSON.stringify(res.body)).toEqual({ status: 200, body: { ok: true, id: parcelCode } });
    expect(await jobRow(s, jobId)).toMatchObject({ status: 'handed_over', parcel_id: seeded.parcelId });
    expect(await parcelRow(s, seeded.parcelId)).toMatchObject({
      code: parcelCode,
      stage: 1,
      status: 'open',
      resolution: null,
      recheck_piece_id: null,
      verdict: 'incomplete',
      gap_net_units: null,
      loss_units: null,
      stopped_at: null,
      arrived_at: SERVER_NOW,
      // The old tag weight goes with the old weighing (EP-21-S15).
      tag_weight_units: null,
      tag_weight_scale_id: null,
      tag_weighed_by: null,
      tag_weighed_by_name: null,
      tag_weighed_at: null,
    });
    expect(await count('select count(*)::int as n from parcel_weighings where parcel_id = $1', [seeded.parcelId])).toBe(0);
    expect(await count('select count(*)::int as n from parcel_qc_ticks where parcel_id = $1', [seeded.parcelId])).toBe(0);
  });

  it('S7 AC2: the 8 draft pieces (and their photos) no longer exist and no new parcel was made', async () => {
    const s = await newJobShop(h);
    const { jobId, seeded } = await sentBackJob(s);
    expect(seeded.pieceIds).toHaveLength(8);
    const parcels = await count('select count(*)::int as n from parcels where shop_id = $1', [s.shop.shopId]);
    expect((await handOver(s, jobId, s.karigar)).status).toBe(200);
    expect(await count('select count(*)::int as n from pieces where id = any($1)', [seeded.pieceIds])).toBe(0);
    expect(await count('select count(*)::int as n from attachments where piece_id = any($1)', [seeded.pieceIds])).toBe(0);
    expect(await count('select count(*)::int as n from parcels where shop_id = $1', [s.shop.shopId])).toBe(parcels);
  });

  it('S7 audit: job_handed_over and parcel_reset_after_send_back keep the stage, verdict, weighing count and cleared tags', async () => {
    const s = await newJobShop(h);
    const { jobId, parcelCode, seeded } = await sentBackJob(s);
    const before = await count(`select count(*)::int as n from audit_entries where shop_id = $1 and kind = 'parcel_created'`, [s.shop.shopId]);
    expect((await handOver(s, jobId, s.karigar)).status).toBe(200);
    const { rows } = await h.pool.query(
      `select kind, entity_type, entity_id, reference, actor_role, before_value, after_value from audit_entries
        where shop_id = $1 and kind = 'parcel_reset_after_send_back'`,
      [s.shop.shopId],
    );
    expect(rows).toEqual([
      {
        kind: 'parcel_reset_after_send_back',
        entity_type: 'parcel',
        entity_id: parcelCode,
        reference: jobId,
        actor_role: 'karigar',
        before_value: { stage: 3, verdict: 'mismatch', weighings: 2, draftTags: seeded.tags },
        after_value: { stage: 1, verdict: 'incomplete', weighings: 0, draftTags: [] },
      },
    ]);
    const handedOver = await h.pool.query(
      `select before_value, after_value from audit_entries where shop_id = $1 and kind = 'job_handed_over' and entity_id = $2`,
      [s.shop.shopId, jobId],
    );
    // The first hand-over (ready) and the one after the send-back (on_bench), both into the same parcel.
    expect(handedOver.rows).toHaveLength(2);
    expect(handedOver.rows).toContainEqual(
      expect.objectContaining({ before_value: expect.objectContaining({ status: 'on_bench' }), after_value: { status: 'handed_over', parcelId: parcelCode } }),
    );
    expect(await count(`select count(*)::int as n from audit_entries where shop_id = $1 and kind = 'parcel_created'`, [s.shop.shopId])).toBe(before);
  });

  it('S7 AC1, AC2: the screen path (send-back, "Ready for checking", then "Sent to the showroom") resets the same parcel and makes no new one', async () => {
    const s = await newJobShop(h);
    const { jobId, parcelCode, seeded } = await sentBackJob(s);
    const parcels = await count('select count(*)::int as n from parcels where shop_id = $1', [s.shop.shopId]);
    const ready = await h.call('markJobReady', { jobId, version: await jobVersion(h, s, jobId) }, { session: s.karigar });
    expect(ready.status, JSON.stringify(ready.body)).toBe(200);
    expect(await jobRow(s, jobId)).toMatchObject({ status: 'ready', parcel_id: seeded.parcelId });
    const res = await handOver(s, jobId, s.karigar);
    expect(res, JSON.stringify(res.body)).toEqual({ status: 200, body: { ok: true, id: parcelCode } });
    expect(await jobRow(s, jobId)).toMatchObject({ status: 'handed_over', parcel_id: seeded.parcelId });
    expect(await parcelRow(s, seeded.parcelId)).toMatchObject({ code: parcelCode, stage: 1, status: 'open', resolution: null, verdict: 'incomplete' });
    expect(await count('select count(*)::int as n from parcels where shop_id = $1', [s.shop.shopId])).toBe(parcels);
    expect(await count('select count(*)::int as n from pieces where id = any($1)', [seeded.pieceIds])).toBe(0);
    expect(await count('select count(*)::int as n from parcel_weighings where parcel_id = $1', [seeded.parcelId])).toBe(0);
    expect(await count('select count(*)::int as n from parcel_qc_ticks where parcel_id = $1', [seeded.parcelId])).toBe(0);
    expect(await count(`select count(*)::int as n from audit_entries where shop_id = $1 and kind = 'parcel_reset_after_send_back'`, [s.shop.shopId])).toBe(1);
  });
  it('S7 AC3: an on_bench job whose parcel is not sent back is told "Mark the job ready before handing it over."', async () => {
    const s = await newJobShop(h);
    const { jobId, seeded } = await sentBackJob(s);
    await h.pool.query(`update parcels set resolution = 'rechecking' where id = $1`, [seeded.parcelId]);
    const was = await snapshot(s, jobId, seeded);
    expect(await handOver(s, jobId, s.karigar)).toEqual(refused('Mark the job ready before handing it over.'));
    expect(await snapshot(s, jobId, seeded)).toEqual(was);
  });

  it('S7 AC4: a piece past draft in the parcel refuses the hand-over and nothing changes', async () => {
    const s = await newJobShop(h);
    const { jobId, seeded } = await sentBackJob(s);
    await h.pool.query(`update pieces set status = 'with_owner' where id = $1`, [seeded.pieceIds[7]]);
    const was = await snapshot(s, jobId, seeded);
    expect(await handOver(s, jobId, s.karigar)).toEqual(refused(JOB_MESSAGES.parcelHasTaggedPieces));
    expect(await snapshot(s, jobId, seeded)).toEqual(was);
  });

  it('S7 AC4 rule: a draft piece another record points at (a raised problem) refuses the hand-over and nothing changes', async () => {
    const s = await newJobShop(h);
    const { jobId, seeded } = await sentBackJob(s);
    await h.pool.query(
      `insert into problems (shop_id, code, target_kind, piece_id, text, status) values ($1, 'PR-701', 'piece', $2, 'Loose stone', 'open')`,
      [s.shop.shopId, seeded.pieceIds[4]],
    );
    const was = await snapshot(s, jobId, seeded);
    expect(await handOver(s, jobId, s.karigar)).toEqual(refused(JOB_MESSAGES.parcelHasTaggedPieces));
    expect(await snapshot(s, jobId, seeded)).toEqual(was);
  });

  it('S7 rule: a stale job version is a conflict and a stopped job is refused; staff may hand over for the karigar', async () => {
    const s = await newJobShop(h);
    const { jobId, parcelCode, seeded } = await sentBackJob(s);
    const stale = await h.call('handOver', { jobId, version: (await jobVersion(h, s, jobId)) - 1 }, { session: s.karigar });
    expect(stale.status).toBe(409);
    await h.pool.query('update karigar_jobs set stopped = true where shop_id = $1 and code = $2', [s.shop.shopId, jobId]);
    expect(await handOver(s, jobId, s.karigar)).toEqual(refused(JOB_MESSAGES.stopped));
    await h.pool.query('update karigar_jobs set stopped = false where shop_id = $1 and code = $2', [s.shop.shopId, jobId]);
    const res = await handOver(s, jobId, s.staff);
    expect(res.body).toEqual({ ok: true, id: parcelCode });
    expect(await parcelRow(s, seeded.parcelId)).toMatchObject({ stage: 1, resolution: null });
  });
});

describeDb('EP-20-S7 AC5 the reset reaches the staff stream', () => {
  let h: LiveHarness;
  beforeAll(async () => {
    h = await startLiveHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  it('S7 AC5: Rajesh’s stream gets "Parcel handed over by karigar" with the same parcel code', async () => {
    const rajesh = await h.user('Rajesh Verma', 'staff');
    const vijay = await h.user('Vijay Kumar', 'karigar');
    await addPurity(h.pool, h.shop, { code: 'PUR-001', label: '22K', fineness: 916 });
    await addLedgerEntry(h.pool, h.shop, { kind: 'opening', deltaUnits: 8_125_800, note: 'Opening balance' });
    const sent = await h.call(
      'createOrderCopyAndJob',
      {
        title: 'Temple haram',
        brief: 'Kemp stones, set deep',
        qty: 1,
        purityId: 'PUR-001',
        targetGrossG: '80.0000',
        targetNetG: '72.0000',
        toleranceG: '0.5000',
        karigarId: 'KG-VijayKumar',
        dueDate: '2026-11-28',
        goldIssuedG: '81.0000',
      },
      rajesh.token,
    );
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    const jobId = sent.body.id as string;
    const steps: Array<[string, Record<string, unknown>]> = [
      ['acceptJob', { confirmedDate: '2026-11-26' }],
      ['startJob', {}],
      ['markJobReady', {}],
      ['handOver', {}],
    ];
    let parcelCode = '';
    for (const [i, [op, extra]] of steps.entries()) {
      const res = await h.call(op, { jobId, version: i + 1, ...extra }, vijay.token);
      expect(res.status, `${op}: ${JSON.stringify(res.body)}`).toBe(200);
      if (op === 'handOver') parcelCode = res.body.id as string;
    }
    const seeded = await seedSendBack(h.pool, h.shop, jobId, { tagPrefix: 'TAG-71' });
    const staffStream = await h.connect(rajesh.token);
    const version = (await h.pool.query<{ version: number }>('select version from karigar_jobs where code = $1 and shop_id = $2', [jobId, h.shop.shopId])).rows[0]
      .version;
    const t0 = Date.now();
    const res = await h.call('handOver', { jobId, version }, vijay.token, { 'idempotency-key': 's7-ac5-reset' });
    expect(res.body).toEqual({ ok: true, id: parcelCode });
    const parcelVersion = (await h.pool.query<{ version: number }>('select version from parcels where id = $1', [seeded.parcelId])).rows[0].version;
    await staffStream.waitFor(
      (m) =>
        m.type === 'event' && m.event.name === 'Parcel handed over by karigar' && m.event.entityId === parcelCode && m.event.entityVersion === parcelVersion,
      2_000,
    );
    expect(Date.now() - t0).toBeLessThan(1_000);
  });
});
