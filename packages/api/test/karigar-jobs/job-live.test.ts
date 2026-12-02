/**
 * EP-19-S7: every committed send and move records "Karigar job status changed" in its own
 * transaction; after the commit owner and staff streams and the job's own karigar receive it with
 * the job code and version, another karigar receives nothing, and a refused move emits nothing.
 * Same harness as test/pool/pool-live.test.ts and test/live/karigar-events.test.ts.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type LiveHarness, type LiveTestClient, sleep, startLiveHarness } from '../live/live-test-helpers.js';
import { addLedgerEntry } from '../pool/pool-api-helpers.js';
import { addPurity } from '../reference/reference-test-helpers.js';

const NAME = 'Karigar job status changed';
type Person = { id: string; token: string };

describeDb('EP-19-S7 job status changes reach the shop floor and the job’s own karigar', () => {
  let h: LiveHarness;
  let sanjay: Person;
  let rajesh: Person;
  let lakshmi: Person;
  let vijay: Person;
  let ownerStream: LiveTestClient;
  let staffStream: LiveTestClient;
  let lakshmiStream: LiveTestClient;
  let vijayStream: LiveTestClient;
  let jobId: string;
  beforeAll(async () => {
    h = await startLiveHarness();
    sanjay = await h.user('Sanjay Seth', 'owner');
    rajesh = await h.user('Rajesh Verma', 'staff');
    lakshmi = await h.user('Lakshmi Devi', 'karigar');
    vijay = await h.user('Vijay Kumar', 'karigar');
    await addPurity(h.pool, h.shop, { code: 'PUR-001', label: '22K', fineness: 916 });
    await addLedgerEntry(h.pool, h.shop, { kind: 'opening', deltaUnits: 8_125_800, note: 'Opening balance' });
    ownerStream = await h.connect(sanjay.token);
    staffStream = await h.connect(rajesh.token);
    lakshmiStream = await h.connect(lakshmi.token);
    vijayStream = await h.connect(vijay.token);
  });
  afterAll(async () => {
    await h?.close();
  });

  const jobEvents = (c: LiveTestClient) => c.events().filter((e) => e.name === NAME);
  const reached = (c: LiveTestClient, version: number) =>
    c.waitFor((m) => m.type === 'event' && m.event.name === NAME && m.event.entityId === jobId && m.event.entityVersion === version, 2_000);
  const outboxCount = async () =>
    Number(
      (await h.pool.query('select count(*) from outbox_events where shop_id = $1 and topic = $2', [h.shop.shopId, 'karigar_job.status_changed']))
        .rows[0].count,
    );

  it('send: owner, staff and Lakshmi get the job at version 1, with no brief or figure in the envelope', async () => {
    const res = await h.call(
      'createOrderCopyAndJob',
      {
        title: 'Chettinad long haram',
        brief: 'Goddess Lakshmi centre',
        qty: 2,
        purityId: 'PUR-001',
        targetGrossG: '80.0000',
        targetNetG: '72.0000',
        toleranceG: '0.5000',
        karigarId: 'KG-LakshmiDevi',
        dueDate: '2026-11-28',
        goldIssuedG: '162.4000',
      },
      rajesh.token,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    jobId = res.body.id as string;
    for (const stream of [ownerStream, staffStream, lakshmiStream]) await reached(stream, 1);
    const event = jobEvents(staffStream).at(-1);
    expect(event).toMatchObject({ entityType: 'karigar_job', entityId: jobId, entityVersion: 1 });
    expect(JSON.stringify(jobEvents(lakshmiStream))).not.toMatch(/Goddess|162\.4|1624000|Chettinad/);
  });

  it('AC1: Lakshmi accepts and Rajesh’s stream gets the change within about a second', async () => {
    const t0 = Date.now();
    const res = await h.call('acceptJob', { jobId, version: 1, confirmedDate: '2026-11-26' }, lakshmi.token);
    expect(res).toEqual({ status: 200, body: { ok: true } });
    await reached(staffStream, 2);
    expect(Date.now() - t0).toBeLessThan(1_000);
    await reached(ownerStream, 2);
    await reached(lakshmiStream, 2);
  });

  it('AC2: Vijay Kumar receives no event for Lakshmi’s job', async () => {
    await sleep(200);
    expect(vijayStream.events().filter((e) => e.entityType === 'karigar_job')).toEqual([]);
  });

  it('AC3: a refused move emits nothing', async () => {
    const before = await outboxCount();
    const seen = jobEvents(staffStream).length;
    const refused = await h.call('markJobReady', { jobId, version: 2 }, lakshmi.token);
    expect(refused).toMatchObject({ status: 422, body: { code: 'rule_refused' } });
    const stale = await h.call('startJob', { jobId, version: 1 }, lakshmi.token);
    expect(stale).toMatchObject({ status: 409 });
    await sleep(300);
    expect(await outboxCount()).toBe(before);
    expect(jobEvents(staffStream)).toHaveLength(seen);
  });
});
