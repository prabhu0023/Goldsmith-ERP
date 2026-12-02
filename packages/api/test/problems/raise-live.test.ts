/**
 * EP-24-S11: a raised stop reaches the owner and the open screens within about a second. Rajesh
 * Verma and Deepak Rao (staff), Sanjay Seth (owner), Vijay Kumar and Lakshmi Devi (karigars) sign
 * in for real with the shared LiveClient (test/parcels/live-parcel-helpers.ts). The owner gets the
 * EP-11 notice when the notification consumer runs, as test/notifications/event-rules.test.ts
 * runs it. A rolled-back raise publishes nothing.
 */
import { PARCEL_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { raiseProblem } from '../../src/problems/raise-problem.js';
import { describeDb } from '../db/db-test-helpers.js';
import { manualClock } from '../jobs/job-test-helpers.js';
import { type LiveHarness, sleep, startLiveHarness } from '../live/live-test-helpers.js';
import { notificationsOf, notifyConsumer } from '../notifications/notify-test-helpers.js';
import { type Browser, ITEM_8, openBrowser, PARCEL, seedDraftPieces, seedWeighedParcel, until } from '../parcels/live-parcel-helpers.js';
import { TWELVE } from '../match-gate/match-gate-helpers.js';
import { addLedgerEntry } from '../pool/pool-api-helpers.js';
import { addPurity } from '../reference/reference-test-helpers.js';
import { stockPiece } from './problem-test-helpers.js';
const STOPPED_EVENT = 'Parcel stopped (mismatch or raised problem)';
const UNDER = 'Parcel is 138 mg under';
const LOOSE = 'Two kemp stones cracked while setting';
describeDb('EP-24-S11 a raised stop is pushed live', () => {
  let h: LiveHarness;
  let rajesh: Browser;
  let deepak: Browser;
  let sanjay: Browser;
  let vijay: Browser;
  let lakshmi: Browser;
  beforeAll(async () => {
    h = await startLiveHarness();
    rajesh = await openBrowser(h, 'Rajesh Verma');
    deepak = await openBrowser(h, 'Deepak Rao');
    sanjay = await openBrowser(h, 'Sanjay Seth', 'owner');
    vijay = await openBrowser(h, 'Vijay Kumar', 'karigar');
    lakshmi = await openBrowser(h, 'Lakshmi Devi', 'karigar');
    const parcelId = await seedWeighedParcel(h, rajesh.token);
    await seedDraftPieces(h, parcelId, TWELVE);
    deepak.client.joinPresence(PARCEL);
    await until(
      () => h.live.connections().some((c) => c.id === deepak.client.connectionId() && c.channels.includes(`parcel:${PARCEL}`)),
      2_000,
      'Deepak on BATCH-2026-044',
    );
  });
  afterAll(async () => {
    for (const b of [rajesh, deepak, sanjay, vijay, lakshmi]) b?.client.stop();
    await h?.close();
  });
  const drain = () => notifyConsumer(h.pool, manualClock('2026-11-21T10:00:00Z'), h.shop).drain();
  const eventOf = (b: Browser, name: string, entityId: string) => () => b.events.some((e) => e.name === name && e.entityId === entityId);
  it('S11 AC1, AC2: Rajesh stops BATCH-2026-044; within 1 s Sanjay and Deepak (on the parcel) get it, Deepak reads stopped and his tag save is refused', async () => {
    const t0 = Date.now();
    const res = await h.call('raiseProblem', { targetKind: 'parcel', targetId: PARCEL, text: UNDER }, rajesh.token);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    await until(eventOf(sanjay, STOPPED_EVENT, PARCEL), 1_000, 'Sanjay receiving the stop');
    await until(eventOf(deepak, STOPPED_EVENT, PARCEL), 1_000, 'Deepak receiving the stop');
    expect(Date.now() - t0).toBeLessThan(1_000);
    // The live freeze: Deepak's refetch reads stopped and his next save is refused.
    const read = await h.call('readParcel', { parcelId: PARCEL }, deepak.token);
    expect(read.status).toBe(200);
    expect((read.body.parcel as { status: string }).status).toBe('stopped');
    expect(await h.call('saveTag', { ...ITEM_8, tagNo: 'TAG-9199' }, deepak.token)).toEqual({
      status: 422,
      body: { code: 'rule_refused', message: PARCEL_MESSAGES.stopped },
    });
    await drain();
    const notices = await notificationsOf(h.pool, h.shop, 'parcel_problem');
    expect(notices.length).toBeGreaterThan(0);
    for (const n of notices) {
      expect({ to: n.recipient_user_id, entity: n.entity_id, variables: n.variables }, n.channel).toEqual({
        to: sanjay.userId,
        entity: PARCEL,
        variables: { batchId: PARCEL, raisedByName: 'Rajesh Verma', note: UNDER },
      });
    }
  });
  it("S11 AC3: Vijay stops his own job; Sanjay gets the job change within 1 s and the stopped notice; Lakshmi's phone gets nothing", async () => {
    await h.pool.query(`update karigars set name = 'Vijay Kumar' where shop_id = $1 and code = 'KG-VijayKumar'`, [h.shop.shopId]);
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
    expect((await h.call('acceptJob', { jobId, version: 1, confirmedDate: '2026-11-26' }, vijay.token)).status).toBe(200);
    expect((await h.call('startJob', { jobId, version: 2 }, vijay.token)).status).toBe(200);
    const t0 = Date.now();
    const res = await h.call('raiseProblem', { targetKind: 'job', targetId: jobId, text: LOOSE }, vijay.token);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    await until(
      () => sanjay.events.some((e) => e.name === 'Karigar job status changed' && e.entityId === jobId && e.entityVersion === 4),
      1_000,
      'Sanjay receiving the stopped job',
    );
    expect(Date.now() - t0).toBeLessThan(1_000);
    await until(eventOf(vijay, 'Karigar job status changed', jobId), 1_000, 'Vijay receiving his own job change');
    await sleep(200);
    expect(lakshmi.events.filter((e) => e.entityId === jobId)).toEqual([]);
    await drain();
    const notices = await notificationsOf(h.pool, h.shop, 'job_stopped');
    expect(notices.length).toBeGreaterThan(0);
    for (const n of notices) {
      expect({ to: n.recipient_user_id, variables: n.variables }, n.channel).toEqual({
        to: sanjay.userId,
        variables: { karigarName: 'Vijay Kumar', jobId, note: LOOSE },
      });
    }
  });
  it('S11 AC4: Deepak stops TAG-8802; within 1 s Rajesh has "Problem raised on a job or piece" and his Can sell refetch drops it', async () => {
    await stockPiece(h, h.shop, 'TAG-8802');
    const canSell = async () => {
      const res = await h.call('listPieces', { filter: 'can_sell', pageSize: 200 }, rajesh.token);
      expect(res.status).toBe(200);
      return (res.body.items as Array<{ tagNo: string }>).map((p) => p.tagNo);
    };
    expect(await canSell()).toContain('TAG-8802');
    const t0 = Date.now();
    const res = await h.call('raiseProblem', { targetKind: 'piece', targetId: 'TAG-8802', text: 'Hallmark stamp does not match the HUID' }, deepak.token);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    await until(eventOf(rajesh, 'Problem raised on a job or piece', 'TAG-8802'), 1_000, 'Rajesh receiving the piece stop');
    expect(Date.now() - t0).toBeLessThan(1_000);
    expect(await canSell()).not.toContain('TAG-8802');
  });
  it('S11 AC5: a raise whose transaction rolls back records no outbox row, so nothing is published or notified', async () => {
    await stockPiece(h, h.shop, 'TAG-8803');
    const from = sanjay.events.length;
    const ctx = { by: { id: rajesh.userId, name: 'Rajesh Verma', role: 'staff' as const }, at: new Date(), shop: h.shop };
    await expect(
      withTransaction(h.pool, async (client) => {
        await raiseProblem({ client, afterCommit: () => {} }, ctx, { targetKind: 'piece', targetId: 'TAG-8803', text: 'Stone loose' });
        throw new Error('rolled back');
      }),
    ).rejects.toThrow('rolled back');
    const { rows } = await h.pool.query(`select 1 from outbox_events where shop_id = $1 and entity_id = 'TAG-8803'`, [h.shop.shopId]);
    expect(rows).toEqual([]);
    const problems = await h.pool.query(`select 1 from problems p join pieces x on x.id = p.piece_id where x.tag_no = 'TAG-8803' and p.shop_id = $1`, [h.shop.shopId]);
    expect(problems.rows).toEqual([]);
    await sleep(200);
    expect(sanjay.events.slice(from).filter((e) => e.entityId === 'TAG-8803')).toEqual([]);
    expect(rajesh.events.filter((e) => e.entityId === 'TAG-8803')).toEqual([]);
  });
});
