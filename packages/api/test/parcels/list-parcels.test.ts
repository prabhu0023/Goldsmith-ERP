/**
 * EP-21-S10 (server): List Parcels gives open and stopped parcels newest arrival first with stage
 * and counts, the oldest draft's time for the draft-age flag, and cursor pages; a karigar is
 * refused. A hand-over reaches the staff stream, and the list then has the new parcel on top.
 */
import { draftAgeLabel, nextAction, type ParcelStage, type ParcelStatus } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type LiveHarness, type LiveTestClient, startLiveHarness } from '../live/live-test-helpers.js';
import { addLedgerEntry } from '../pool/pool-api-helpers.js';
import { addPurity } from '../reference/reference-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { addDraftPiece, addHandedParcel, KINDS, newParcelShop, type ParcelShop, recordArrival } from './parcel-test-helpers.js';
interface Item {
  id: string;
  karigar: { id: string; name: string };
  jobId: string | null;
  poRef: string | null;
  arrivedAt: string;
  stage: ParcelStage;
  status: ParcelStatus;
  tagged: number;
  expected: number;
  oldestDraftAt: string | null;
  version: number;
}
const DAY = 24 * 60 * 60 * 1000;
const hoursBefore = (h: number) => new Date(SERVER_NOW.getTime() - h * 3600_000);
describeDb('EP-21-S10 the parcels-in list', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });
  const list = async (s: ParcelShop, body: Record<string, unknown> = {}, session = s.staff) => {
    const res = await h.call('listParcels', body, { session });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body as { items: Item[]; nextCursor: string | null; pageSize: number };
  };
  /** BATCH-2026-045 not weighed, 044 with 7 of 12 tagged, 043 with 9 of 9 tagged. */
  const threeParcels = async (s: ParcelShop) => {
    await addHandedParcel(h, s, 'BATCH-2026-043', { arrivedAt: hoursBefore(30) });
    await addHandedParcel(h, s, 'BATCH-2026-044', { arrivedAt: hoursBefore(20) });
    await addHandedParcel(h, s, 'BATCH-2026-045', { arrivedAt: hoursBefore(2) });
    expect((await recordArrival(h, s, 'BATCH-2026-044')).status).toBe(200);
    expect((await recordArrival(h, s, 'BATCH-2026-043', { manifest: [{ kindId: KINDS.haram.code, count: 9 }] })).status).toBe(200);
    const ids = await h.pool.query<{ code: string; id: string }>('select code, id from parcels where shop_id = $1', [s.shop.shopId]);
    const idOf = (code: string) => ids.rows.find((r) => r.code === code)?.id ?? '';
    for (let i = 1; i <= 7; i++) await addDraftPiece(h, s, idOf('BATCH-2026-044'), `TAG-91${String(i).padStart(2, '0')}`);
    for (let i = 1; i <= 9; i++) await addDraftPiece(h, s, idOf('BATCH-2026-043'), `TAG-92${String(i).padStart(2, '0')}`);
    await h.pool.query(`update parcels set stage = 3 where shop_id = $1 and code = 'BATCH-2026-043'`, [s.shop.shopId]);
  };
  it('S10 AC1: not weighed, 7 of 12 and fully tagged show Weigh it, Keep tagging and Match and release, newest first', async () => {
    const s = await newParcelShop(h);
    await threeParcels(s);
    const { items } = await list(s);
    expect(items.map((p) => [p.id, p.stage, p.tagged, p.expected, nextAction(p.stage, p.status)])).toEqual([
      ['BATCH-2026-045', 1, 0, 0, 'Weigh it'],
      ['BATCH-2026-044', 2, 7, 12, 'Keep tagging'],
      ['BATCH-2026-043', 3, 9, 9, 'Match and release'],
    ]);
    expect(items[0]).toMatchObject({ karigar: { id: 'KG-02', name: 'Mahesh Soni' }, jobId: null, status: 'open', arrivedAt: hoursBefore(2).toISOString() });
  });
  it('S10 AC2: a draft tagged 3 days ago gives its time, read as "Draft for 3 days"; a fresh one is not flagged', async () => {
    const s = await newParcelShop(h);
    const old = await addHandedParcel(h, s, 'BATCH-2026-044', { arrivedAt: hoursBefore(80) });
    const fresh = await addHandedParcel(h, s, 'BATCH-2026-045', { arrivedAt: hoursBefore(5) });
    await addDraftPiece(h, s, old, 'TAG-9101', { taggedAt: new Date(SERVER_NOW.getTime() - 3 * DAY) });
    await addDraftPiece(h, s, old, 'TAG-9102', { taggedAt: hoursBefore(1) });
    await addDraftPiece(h, s, fresh, 'TAG-9103', { taggedAt: hoursBefore(4) });
    const { items } = await list(s);
    const byId = Object.fromEntries(items.map((p) => [p.id, p]));
    expect(byId['BATCH-2026-044'].oldestDraftAt).toBe(new Date(SERVER_NOW.getTime() - 3 * DAY).toISOString());
    expect(draftAgeLabel(Date.parse(byId['BATCH-2026-044'].oldestDraftAt ?? ''), SERVER_NOW.getTime())).toBe('Draft for 3 days');
    expect(draftAgeLabel(Date.parse(byId['BATCH-2026-045'].oldestDraftAt ?? ''), SERVER_NOW.getTime())).toBeNull();
  });
  it('S10 AC4: a stopped parcel is listed with Open, a released one is not', async () => {
    const s = await newParcelShop(h);
    await addHandedParcel(h, s, 'BATCH-2026-041', { status: 'released' });
    await addHandedParcel(h, s, 'BATCH-2026-042', { arrivedAt: hoursBefore(1) });
    expect((await recordArrival(h, s, 'BATCH-2026-042')).status).toBe(200);
    await h.pool.query(`update parcels set status = 'stopped' where shop_id = $1 and code = 'BATCH-2026-042'`, [s.shop.shopId]);
    const { items } = await list(s);
    expect(items.map((p) => [p.id, p.status, nextAction(p.stage, p.status)])).toEqual([['BATCH-2026-042', 'stopped', 'Open']]);
  });
  it('S10 AC5: with 500 parcels the first page arrives in under 2 s and the cursor reaches the end', async () => {
    const s = await newParcelShop(h);
    await h.pool.query(
      `insert into parcels (shop_id, location_id, code, karigar_id, arrived_at)
       select $1, $2, 'BATCH-2025-' || lpad(n::text, 3, '0'), $3, $4::timestamptz - n * interval '1 minute'
         from generate_series(1, 500) as n`,
      [s.shop.shopId, s.shop.locationId, s.karigarId, SERVER_NOW],
    );
    const t0 = Date.now();
    const first = await list(s);
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(first.items).toHaveLength(50);
    expect(first.items[0].id).toBe('BATCH-2025-001');
    const seen = [...first.items];
    let cursor = first.nextCursor;
    while (cursor !== null) {
      const page = await list(s, { cursor, pageSize: 200 });
      seen.push(...page.items);
      cursor = page.nextCursor;
    }
    expect(seen).toHaveLength(500);
    expect(new Set(seen.map((p) => p.id)).size).toBe(500);
    expect(seen.at(-1)?.id).toBe('BATCH-2025-500');
  });
  it('S10 rule: readParcel of an unknown parcel is not_found, and a karigar is refused', async () => {
    const s = await newParcelShop(h);
    expect(await h.call('readParcel', { parcelId: 'BATCH-2026-404' }, { session: s.staff })).toMatchObject({
      status: 404,
      body: { code: 'not_found', message: 'Parcel BATCH-2026-404 was not found.' },
    });
    await addHandedParcel(h, s);
    expect(await h.call('readParcel', { parcelId: 'BATCH-2026-044' }, { session: s.karigar })).toMatchObject({
      status: 403,
      body: { code: 'forbidden' },
    });
  });
  it('S10 rule: a karigar is refused, and a bad cursor is a validation error', async () => {
    const s = await newParcelShop(h);
    expect(await h.call('listParcels', {}, { session: s.karigar })).toMatchObject({
      status: 403,
      body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' },
    });
    expect((await h.call('listParcels', { cursor: 'nope' }, { session: s.staff })).body).toMatchObject({ code: 'validation', field: 'cursor' });
    expect((await list(s, {}, s.owner)).items).toEqual([]);
  });
});
describeDb('EP-21-S10 AC3 a handed-over parcel reaches the list live', () => {
  let h: LiveHarness;
  let staffStream: LiveTestClient;
  let rajesh: { id: string; token: string };
  let lakshmi: { id: string; token: string };
  beforeAll(async () => {
    h = await startLiveHarness();
    rajesh = await h.user('Rajesh Verma', 'staff');
    lakshmi = await h.user('Lakshmi Devi', 'karigar');
    await addPurity(h.pool, h.shop, { code: 'PUR-001', label: '22K', fineness: 916 });
    await addLedgerEntry(h.pool, h.shop, { kind: 'opening', deltaUnits: 8_125_800, note: 'Opening balance' });
    staffStream = await h.connect(rajesh.token);
  });
  afterAll(async () => {
    await h?.close();
  });
  it('S10 AC3: a karigar hands over MO-2026-NNN; the staff stream gets the event within about a second and the list has it on top', async () => {
    const sent = await h.call(
      'createOrderCopyAndJob',
      {
        title: 'Chettinad long haram',
        brief: 'Goddess Lakshmi centre',
        qty: 1,
        purityId: 'PUR-001',
        targetGrossG: '80.0000',
        targetNetG: '72.0000',
        toleranceG: '0.5000',
        karigarId: 'KG-LakshmiDevi',
        dueDate: '2026-11-28',
        goldIssuedG: '81.2000',
      },
      rajesh.token,
    );
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    const jobId = sent.body.id as string;
    const steps: Array<[string, Record<string, unknown>]> = [
      ['acceptJob', { confirmedDate: '2026-11-26' }],
      ['startJob', {}],
      ['markJobReady', {}],
    ];
    for (const [i, [op, extra]] of steps.entries()) {
      expect((await h.call(op, { jobId, version: i + 1, ...extra }, lakshmi.token)).status).toBe(200);
    }
    const t0 = Date.now();
    const handed = await h.call('handOver', { jobId, version: 4 }, lakshmi.token);
    expect(handed.status, JSON.stringify(handed.body)).toBe(200);
    const parcelCode = handed.body.id as string;
    await staffStream.waitFor((m) => m.type === 'event' && m.event.name === 'Parcel handed over by karigar' && m.event.entityId === parcelCode, 2_000);
    const listed = await h.call('listParcels', {}, rajesh.token);
    expect(Date.now() - t0).toBeLessThan(1_000);
    const items = (listed.body as { items: Item[] }).items;
    expect(items[0]).toMatchObject({ id: parcelCode, jobId, stage: 1, status: 'open' });
  });
});
