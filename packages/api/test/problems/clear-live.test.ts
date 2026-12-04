/**
 * EP-24-S12: a clear is pushed live so the target unfreezes on every open screen within about a
 * second. Sanjay Seth (owner, on two devices), Rajesh Verma and Deepak Rao (staff) and Vijay Kumar
 * (karigar) sign in for real with the shared LiveClient (test/parcels/live-parcel-helpers.ts). A
 * clear that leaves another problem open says how many remain and leaves the target frozen; a
 * no-op clear publishes nothing.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addKarigar, describeDb } from '../db/db-test-helpers.js';
import { type LiveHarness, sleep, startLiveHarness } from '../live/live-test-helpers.js';
import { type Browser, openBrowser, until } from '../parcels/live-parcel-helpers.js';
import { addLedgerEntry } from '../pool/pool-api-helpers.js';
import { addPurity } from '../reference/reference-test-helpers.js';
import { stockPiece } from './problem-test-helpers.js';
const JOB_EVENT = 'Karigar job status changed';
const PIECE_CLEARED = 'Problem cleared';
const PARCEL_CLEARED = 'Problem cleared on a parcel';
const PROBLEM_RAISED = 'Problem raised on a job or piece';
const LOOSE = 'Two kemp stones cracked while setting';
const HALLMARK = 'Hallmark stamp does not match the HUID';
describeDb('EP-24-S12 a clearance is pushed live', () => {
  let h: LiveHarness;
  let rajesh: Browser;
  let deepak: Browser;
  let sanjay: Browser;
  let sanjay2: Browser;
  let vijay: Browser;
  let jobId: string;
  beforeAll(async () => {
    h = await startLiveHarness();
    rajesh = await openBrowser(h, 'Rajesh Verma');
    deepak = await openBrowser(h, 'Deepak Rao');
    sanjay = await openBrowser(h, 'Sanjay Seth', 'owner');
    vijay = await openBrowser(h, 'Vijay Kumar', 'karigar');
    sanjay2 = await openBrowser(h, 'Sanjay Seth (second device)', 'owner', sanjay);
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
    jobId = sent.body.id as string;
    expect((await h.call('acceptJob', { jobId, version: 1, confirmedDate: '2026-11-26' }, vijay.token)).status).toBe(200);
  });
  afterAll(async () => {
    for (const b of [rajesh, deepak, sanjay, sanjay2, vijay]) b?.client.stop();
    await h?.close();
  });
  const raise = async (token: string, targetKind: string, targetId: string, text: string) => {
    const res = await h.call('raiseProblem', { targetKind, targetId, text }, token);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body.id as string;
  };
  const clear = async (code: string) => {
    const res = await h.call('clearProblem', { problemId: code }, sanjay.token);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  };
  const eventAfter = (b: Browser, name: string, entityId: string, from: number) => () =>
    b.events.slice(from).some((e) => e.name === name && e.entityId === entityId);
  const outboxFor = async (entityId: string) =>
    (
      await h.pool.query<{ topic: string; payload: Record<string, unknown> }>(
        'select topic, payload from outbox_events where shop_id = $1 and entity_id = $2 order by insert_order',
        [h.shop.shopId, entityId],
      )
    ).rows;
  it('S12 AC1: Sanjay clears the problem on the job; within 1 s Vijay has the change and his refetch is not stopped', async () => {
    const code = await raise(vijay.token, 'job', jobId, LOOSE);
    const mine = async () => (await h.call('readMyJob', { jobId }, vijay.token)).body.job as { stopped: boolean };
    expect((await mine()).stopped).toBe(true);
    const from = vijay.events.length;
    const t0 = Date.now();
    await clear(code);
    await until(eventAfter(vijay, JOB_EVENT, jobId, from), 1_000, 'Vijay receiving the cleared job');
    expect(Date.now() - t0).toBeLessThan(1_000);
    expect((await mine()).stopped).toBe(false);
    expect((await outboxFor(jobId)).filter((r) => r.payload.reason === 'cleared')).toMatchObject([
      { topic: 'karigar_job.status_changed', payload: { reason: 'cleared', problemId: code, openProblems: 0 } },
    ]);
  });
  it('S12 AC2, AC3: the last problem on TAG-8802 is cleared; within 1 s Deepak has it back under Can sell and Sanjay\'s second device sees the list one shorter', async () => {
    await stockPiece(h, h.shop, 'TAG-8802');
    const code = await raise(rajesh.token, 'piece', 'TAG-8802', HALLMARK);
    const canSell = async () => ((await h.call('listPieces', { filter: 'can_sell', pageSize: 200 }, deepak.token)).body.items as Array<{ tagNo: string }>).map((p) => p.tagNo);
    const openOnTablet = async () => ((await h.call('listOpenProblems', {}, sanjay2.token)).body.items as unknown[]).length;
    expect(await canSell()).not.toContain('TAG-8802');
    const before = await openOnTablet();
    const fromDeepak = deepak.events.length;
    const fromTablet = sanjay2.events.length;
    const t0 = Date.now();
    await clear(code);
    await until(eventAfter(deepak, PIECE_CLEARED, 'TAG-8802', fromDeepak), 1_000, 'Deepak receiving the clear');
    await until(eventAfter(sanjay2, PIECE_CLEARED, 'TAG-8802', fromTablet), 1_000, "Sanjay's second device receiving the clear");
    expect(Date.now() - t0).toBeLessThan(1_000);
    expect(await canSell()).toContain('TAG-8802');
    expect(await openOnTablet()).toBe(before - 1);
  });
  it('S12 AC4: one of two problems on TAG-8803 cleared: the event says 1 remains and the piece stays stopped; the last clear says 0', async () => {
    await stockPiece(h, h.shop, 'TAG-8803');
    const first = await raise(rajesh.token, 'piece', 'TAG-8803', HALLMARK);
    const second = await raise(deepak.token, 'piece', 'TAG-8803', 'Clasp bent');
    const from = deepak.events.length;
    await clear(first);
    await until(eventAfter(deepak, PIECE_CLEARED, 'TAG-8803', from), 1_000, 'Deepak receiving the partial clear');
    expect((await outboxFor('TAG-8803')).filter((r) => r.topic === 'problem.cleared')).toMatchObject([
      { topic: 'problem.cleared', payload: { problemId: first, openProblems: 1 } },
    ]);
    const piece = await h.call('readPiece', { tagNo: 'TAG-8803' }, deepak.token);
    expect((piece.body.piece as { status: string }).status).toBe('stopped');
    await clear(second);
    const outbox = await outboxFor('TAG-8803');
    expect(outbox.filter((r) => r.topic === 'problem.raised')).toMatchObject([{ payload: { problemId: first } }, { payload: { problemId: second } }]);
    expect(outbox.filter((r) => r.topic === 'problem.cleared')).toMatchObject([
      { payload: { problemId: first, openProblems: 1 } },
      { payload: { problemId: second, openProblems: 0 } },
    ]);
  });
  it('S12 AC5: a no-op clear of a cleared problem records no outbox row', async () => {
    await stockPiece(h, h.shop, 'TAG-8804');
    const code = await raise(rajesh.token, 'piece', 'TAG-8804', HALLMARK);
    const first = deepak.events.length;
    await clear(code);
    await until(eventAfter(deepak, PIECE_CLEARED, 'TAG-8804', first), 1_000, 'Deepak receiving the real clear');
    const rows = (await outboxFor('TAG-8804')).length;
    const from = deepak.events.length;
    await clear(code);
    expect((await outboxFor('TAG-8804')).length).toBe(rows);
    await sleep(200);
    expect(deepak.events.slice(from).filter((e) => e.entityId === 'TAG-8804')).toEqual([]);
  });
  it('S12 parcel: a clear on BATCH-2026-045 reaches the staff as "Problem cleared on a parcel" within 1 s and readParcel is open (the live unfreeze)', async () => {
    const karigarId = await addKarigar(h.pool, h.shop, 'KG-45');
    await h.pool.query(`insert into parcels (shop_id, location_id, code, karigar_id, arrived_at) values ($1, $2, 'BATCH-2026-045', $3, now())`, [
      h.shop.shopId,
      h.shop.locationId,
      karigarId,
    ]);
    const code = await raise(rajesh.token, 'parcel', 'BATCH-2026-045', 'Parcel is 138 mg under');
    const status = async () => ((await h.call('readParcel', { parcelId: 'BATCH-2026-045' }, deepak.token)).body.parcel as { status: string }).status;
    expect(await status()).toBe('stopped');
    const from = deepak.events.length;
    const t0 = Date.now();
    await clear(code);
    await until(eventAfter(deepak, PARCEL_CLEARED, 'BATCH-2026-045', from), 1_000, 'Deepak receiving the parcel clear');
    expect(Date.now() - t0).toBeLessThan(1_000);
    expect(await status()).toBe('open');
    expect((await outboxFor('BATCH-2026-045')).filter((r) => r.topic === 'parcel.problem_cleared')).toMatchObject([
      { topic: 'parcel.problem_cleared', payload: { problemId: code, openProblems: 0, status: 'open' } },
    ]);
  });
  it('EP-40-S9 AC1: a raise on TAG-8805 reaches staff and the owner as "Problem raised on a job or piece" and never the karigar', async () => {
    await stockPiece(h, h.shop, 'TAG-8805');
    const fromDeepak = deepak.events.length;
    const fromSanjay = sanjay.events.length;
    const fromVijay = vijay.events.length;
    const t0 = Date.now();
    await raise(rajesh.token, 'piece', 'TAG-8805', HALLMARK);
    await until(eventAfter(deepak, PROBLEM_RAISED, 'TAG-8805', fromDeepak), 1_000, 'Deepak receiving the raise');
    await until(eventAfter(sanjay, PROBLEM_RAISED, 'TAG-8805', fromSanjay), 1_000, 'Sanjay receiving the raise');
    expect(Date.now() - t0).toBeLessThan(1_000);
    await sleep(200);
    expect(vijay.events.slice(fromVijay).filter((e) => e.entityId === 'TAG-8805')).toEqual([]);
  });
});
