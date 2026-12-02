/**
 * EP-23-S9: the owner sends a stopped parcel back. The parcel stays stopped with resolution
 * sent_back and no re-check piece, its pieces go back to draft (user answer A, FU-EP23-07), the job
 * is on the bench again and "Karigar job status changed" tells its screens, the karigar's with no
 * gap. Epic AC4: the karigar's next hand-over resets the same parcel through EP-20-S7.
 */
import { JOB_MESSAGES, MATCH_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { insertScoped } from '../../src/db/shop-context.js';
import { describeDb } from '../db/db-test-helpers.js';
import { jobVersion, makeReady, newJobShop, sendJob } from '../karigar-jobs/job-api-helpers.js';
import { newParcelShop, type ParcelShop, refused } from '../parcels/parcel-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import {
  atVersion,
  checkAll,
  entriesOf,
  linkJob,
  openProblem,
  outboxOf,
  PARCEL,
  pieceStatuses,
  releaseRow,
  stoppedParcel,
  storedParcel,
  twelveTagged,
} from './match-gate-helpers.js';
describeDb('EP-23-S9 the owner sends a stopped parcel back', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true });
  });
  afterAll(async () => {
    await h?.close();
  });
  const sendBack = (s: ParcelShop, session = s.owner) => atVersion(h, s, 'ownerSendBack', {}, session);
  const jobStatus = async (s: ParcelShop) =>
    (await h.pool.query<{ status: string }>(`select status from karigar_jobs where shop_id = $1 and code = 'MO-2026-118'`, [s.shop.shopId])).rows[0]
      .status;
  /** BATCH-2026-044 stopped 0.1380 g short, for job MO-2026-118 (handed over). */
  const stoppedJobParcel = async () => {
    const s = await newParcelShop(h);
    const parcelId = await stoppedParcel(h, s);
    await linkJob(h, s, parcelId);
    return { s, parcelId };
  };
  it('S9 AC1: Sanjay sends BATCH-2026-044 back: sent_back, no re-check piece, MO-2026-118 on the bench, pieces draft, parcel still stopped', async () => {
    const { s, parcelId } = await stoppedJobParcel();
    expect(await sendBack(s)).toEqual({ status: 200, body: { ok: true } });
    expect(await releaseRow(h, s)).toMatchObject({ status: 'stopped', resolution: 'sent_back', recheck_piece_id: null, released_at: null });
    expect(await jobStatus(s)).toBe('on_bench');
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('draft'));
    const [entry, ...more] = await entriesOf(h, s, 'parcel_sent_back');
    expect(more).toEqual([]);
    expect(entry).toMatchObject({
      entity_id: PARCEL,
      reference: PARCEL,
      before: { resolution: null, jobStatus: 'handed_over' },
      after: { resolution: 'sent_back', jobStatus: 'on_bench', verdict: 'mismatch', netGapG: -1380, worstGapG: 1380, ceilingHalfSteps: 13, piecesMoved: 12 },
    });
    const moves = (await entriesOf(h, s, 'piece_state_changed')).filter((m) => m.after?.operation === 'parcel_send_back');
    expect(moves).toHaveLength(12);
    for (const m of moves) expect(m).toMatchObject({ before: { status: 'with_owner' }, after: { status: 'draft' } });
  });
  it('S9 rule: the job screens get "Karigar job status changed" (on_bench), with no gap or weight in the event', async () => {
    const { s } = await stoppedJobParcel();
    expect((await sendBack(s)).status).toBe(200);
    const events = await outboxOf(h, s, 'karigar_job.status_changed');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ entity_id: 'MO-2026-118', payload: { status: 'on_bench' } });
    expect(events[0].audience.channels).toEqual(expect.arrayContaining(['role:owner']));
    expect(JSON.stringify(events[0])).not.toMatch(/gap|gross|stone|weight|units|grams|1380|138/i);
  });
  it('S9 AC2 (epic AC4): after the send-back, Mahesh hands over again and the same parcel is back at weighing with its tags cleared', async () => {
    const s = await newJobShop(h);
    await insertScoped(h.pool, s.shop, 'scales', { code: 'SC-BENCH', name: 'Bench balance', readability_units: 1, capacity_units: 6_000_000, status: 'active' });
    const jobId = await sendJob(h, s);
    await makeReady(h, s, jobId);
    const first = await h.call('handOver', { jobId, version: await jobVersion(h, s, jobId) }, { session: s.karigar });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    const code = first.body.id as string;
    const parcelVersion = async () =>
      (await h.pool.query<{ version: number }>('select version from parcels where shop_id = $1 and code = $2', [s.shop.shopId, code])).rows[0].version;
    const arrival = await h.call(
      'recordParcelArrival',
      {
        parcelId: code,
        version: await parcelVersion(),
        weighings: [{ scaleId: 'SC-BENCH', grossG: '160.0000', stoneG: '10.0000' }],
        manifest: [{ kindId: 'CAT-001', count: 2 }],
      },
      { session: s.staff },
    );
    expect(arrival.status, JSON.stringify(arrival.body)).toBe(200);
    const tag = (tagNo: string, grossG: string) => ({ parcelId: code, tagNo, kindId: 'CAT-001', name: 'Long haram', grossG, stoneG: '5.0000', scaleId: 'SC-BENCH' });
    expect((await h.call('saveTag', tag('TAG-7001', '80.0000'), { session: s.staff })).status).toBe(200);
    expect((await h.call('saveTag', tag('TAG-7002', '79.8620'), { session: s.staff })).status).toBe(200);
    const parcel = async () =>
      (
        await h.pool.query(
          `select id, code, stage, status, resolution, verdict,
                  (select count(*)::int from parcel_weighings w where w.parcel_id = p.id) as weighings,
                  (select count(*)::int from pieces x where x.parcel_id = p.id) as pieces
             from parcels p where shop_id = $1 and code = $2`,
          [s.shop.shopId, code],
        )
      ).rows[0];
    expect(await parcel()).toMatchObject({ status: 'stopped', verdict: 'mismatch', weighings: 1, pieces: 2 });
    const sent = await h.call('ownerSendBack', { parcelId: code, version: await parcelVersion() }, { session: s.owner });
    expect(sent, JSON.stringify(sent.body)).toEqual({ status: 200, body: { ok: true } });
    const parcels = (await h.pool.query<{ n: number }>('select count(*)::int as n from parcels where shop_id = $1', [s.shop.shopId])).rows[0].n;
    const again = await h.call('handOver', { jobId, version: await jobVersion(h, s, jobId) }, { session: s.karigar });
    expect(again, JSON.stringify(again.body)).toEqual({ status: 200, body: { ok: true, id: code } });
    expect(await parcel()).toMatchObject({ code, stage: 1, status: 'open', resolution: null, verdict: 'incomplete', weighings: 0, pieces: 0 });
    expect((await h.pool.query<{ n: number }>('select count(*)::int as n from parcels where shop_id = $1', [s.shop.shopId])).rows[0].n).toBe(parcels);
    // The verdict snapshot of the stopped parcel is gone with its tags and weighings.
    const read = await h.call('readParcelVerdict', { parcelId: code }, { session: s.staff });
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.body.verdict).toMatchObject({ verdict: 'incomplete', status: 'open', tagged: 0, expected: 0 });
    // The reset parcel is weighed in again with its item list.
    const reweighed = await h.call(
      'recordParcelArrival',
      {
        parcelId: code,
        version: await parcelVersion(),
        weighings: [{ scaleId: 'SC-BENCH', grossG: '160.0000', stoneG: '10.0000' }],
        manifest: [{ kindId: 'CAT-001', count: 2 }],
      },
      { session: s.staff },
    );
    expect(reweighed.status, JSON.stringify(reweighed.body)).toBe(200);
    expect(await parcel()).toMatchObject({ code, status: 'open', verdict: 'incomplete', weighings: 1, pieces: 0 });
  });
  it('S9 AC3: Rajesh (staff) is refused with forbidden and nothing changes', async () => {
    const { s, parcelId } = await stoppedJobParcel();
    const before = await storedParcel(h, s);
    const res = await sendBack(s, s.staff);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'forbidden', message: 'Only the owner can send a parcel back.' });
    expect(await storedParcel(h, s)).toEqual(before);
    expect(await jobStatus(s)).toBe('handed_over');
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('with_owner'));
  });
  it('S9 AC4: an open or a released parcel is refused with "Only a stopped parcel can be sent back."', async () => {
    const open = await newParcelShop(h);
    await twelveTagged(h, open);
    expect(await sendBack(open)).toEqual(refused(MATCH_MESSAGES.onlyStoppedSendBack));
    const released = await newParcelShop(h);
    const parcelId = await twelveTagged(h, released);
    await checkAll(h, released, parcelId);
    expect((await atVersion(h, released, 'releaseParcel', {}, released.staff)).status).toBe(200);
    expect(await sendBack(released)).toEqual(refused('Only a stopped parcel can be sent back.'));
  });
  it('S9 AC5: with a raised problem open the send-back is refused with "Clear the raised problem first."', async () => {
    const { s, parcelId } = await stoppedJobParcel();
    await openProblem(h, s, parcelId);
    expect(await sendBack(s)).toEqual(refused(MATCH_MESSAGES.clearProblemFirst));
    expect(await jobStatus(s)).toBe('handed_over');
  });
  it('after a send-back the owner\'s three ways out are refused with "This parcel was sent back; it is with the karigar."', async () => {
    const { s, parcelId } = await stoppedJobParcel();
    expect((await sendBack(s)).status).toBe(200);
    const before = await storedParcel(h, s);
    const sentBack = refused(MATCH_MESSAGES.sentBack);
    expect(await sendBack(s)).toEqual(sentBack);
    expect(await atVersion(h, s, 'ownerRecheckTag', { tagNo: 'TAG-9112' }, s.owner)).toEqual(sentBack);
    expect(await atVersion(h, s, 'ownerAcceptLoss', { reason: 'kemp stones lost in setting' }, s.owner)).toEqual(sentBack);
    expect(await storedParcel(h, s)).toEqual(before);
    expect(await releaseRow(h, s)).toMatchObject({ status: 'stopped', resolution: 'sent_back', released_at: null });
    expect(await jobStatus(s)).toBe('on_bench');
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('draft'));
    expect(await entriesOf(h, s, 'parcel_sent_back')).toHaveLength(1);
    expect(await entriesOf(h, s, 'loss_accepted')).toEqual([]);
  });
  it('S9 rule (EP-19-S6): a stopped or cancelled job is refused and nothing changes', async () => {
    for (const [set, message] of [
      ['stopped = true', JOB_MESSAGES.stopped],
      ['cancelled_at = now()', JOB_MESSAGES.cancelled],
    ] as const) {
      const { s, parcelId } = await stoppedJobParcel();
      await h.pool.query(`update karigar_jobs set ${set} where shop_id = $1 and code = 'MO-2026-118'`, [s.shop.shopId]);
      const before = await storedParcel(h, s);
      expect(await sendBack(s)).toEqual(refused(message));
      expect(await storedParcel(h, s)).toEqual(before);
      expect(await releaseRow(h, s)).toMatchObject({ resolution: null });
      expect(await jobStatus(s)).toBe('handed_over');
      expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('with_owner'));
    }
  });
  it('a send-back at an old version is refused with conflict', async () => {
    const { s } = await stoppedJobParcel();
    const version = (await storedParcel(h, s)).version;
    const res = await h.call('ownerSendBack', { parcelId: PARCEL, version: version - 1 }, { session: s.owner });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'conflict' });
  });
});
