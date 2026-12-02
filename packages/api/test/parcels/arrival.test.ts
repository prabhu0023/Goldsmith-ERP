/**
 * EP-21-S2: Record Parcel arrival on a handed-over parcel. The weighing, the manifest, the stage and
 * the audit entry commit together; each refusal stores nothing; a second arrival, or the loser of
 * two at once, is told the parcel has already been weighed.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { expectExactlyOne, releaseTogether } from '../support/concurrency.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import {
  addHandedParcel,
  KINDS,
  MANIFEST_12,
  newParcelShop,
  parcelVersion,
  recordArrival,
  refused,
  storedFor,
} from './parcel-test-helpers.js';
describeDb('EP-21-S2 record a parcel arrival', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });
  it('S2 AC1: 485.5000 and 38.2000 on the Bench balance with 4 rows adding to 12 give one weighing, four rows and stage 2 (epic AC1)', async () => {
    const s = await newParcelShop(h);
    const parcelId = await addHandedParcel(h, s);
    const res = await recordArrival(h, s, 'BATCH-2026-044');
    expect(res, JSON.stringify(res.body)).toMatchObject({ status: 200, body: { ok: true, id: 'BATCH-2026-044' } });
    const weighings = await h.pool.query(
      'select position, label, scale_id, gross_units, stone_units from parcel_weighings where parcel_id = $1',
      [parcelId],
    );
    expect(weighings.rows).toEqual([
      { position: 0, label: 'Whole parcel', scale_id: s.scaleIds['SC-BENCH'], gross_units: 4_855_000, stone_units: 382_000 },
    ]);
    const rows = await h.pool.query('select position, kind, item_count from parcel_manifest_rows where parcel_id = $1 order by position', [
      parcelId,
    ]);
    expect(rows.rows).toEqual([
      { position: 0, kind: KINDS.haram.name, item_count: 4 },
      { position: 1, kind: KINDS.choker.name, item_count: 3 },
      { position: 2, kind: KINDS.kada.name, item_count: 4 },
      { position: 3, kind: KINDS.pendant.name, item_count: 1 },
    ]);
    const parcel = (await h.pool.query('select stage, status, version from parcels where id = $1', [parcelId])).rows[0];
    expect(parcel).toEqual({ stage: 2, status: 'open', version: 2 });
    // "Start tagging · 0 of 12": the read gives the progress the button is drawn from.
    const read = await h.call('readParcel', { parcelId: 'BATCH-2026-044' }, { session: s.staff });
    expect(read.body.parcel).toMatchObject({ stage: 2, progress: { tagged: 0, expected: 12, checked: 0 } });
  });
  it('S2 AC2: the pure gold is computed on read, 447.3000 g from 485.5000 − 38.2000, and nothing is weighed before the arrival', async () => {
    const s = await newParcelShop(h);
    await addHandedParcel(h, s);
    const before = await h.call('readParcel', { parcelId: 'BATCH-2026-044' }, { session: s.staff });
    expect(before.body.parcel).toMatchObject({ weighings: [], totals: { grossG: '0.0000', stoneG: '0.0000', netG: '0.0000' } });
    await recordArrival(h, s, 'BATCH-2026-044');
    const after = await h.call('readParcel', { parcelId: 'BATCH-2026-044' }, { session: s.staff });
    expect(after.body.parcel).toMatchObject({
      weighings: [{ trayNo: 1, label: 'Whole parcel', scaleId: 'SC-BENCH', grossG: '485.5000', stoneG: '38.2000', netG: '447.3000' }],
      totals: { grossG: '485.5000', stoneG: '38.2000', netG: '447.3000' },
    });
  });
  it('S2 AC3: each refusal answers its sentence and stores nothing', async () => {
    const s = await newParcelShop(h);
    const parcelId = await addHandedParcel(h, s);
    const cases: Array<[Record<string, unknown>, unknown]> = [
      [{ weighings: [{ scaleId: 'SC-BENCH', grossG: '485.5000', stoneG: '490.0000' }] }, refused('Stones cannot weigh more than the whole parcel.')],
      [{ weighings: [{ scaleId: '', grossG: '485.5000', stoneG: '38.2000' }] }, refused('Pick the scale this was weighed on.')],
      [{ weighings: [{ scaleId: 'SC-BENCH', grossG: '0', stoneG: '0' }] }, refused('Enter what the parcel weighs on the scale.')],
      [{ manifest: [] }, refused('List what is inside the parcel.')],
      [
        { weighings: [{ scaleId: 'SC-NONE', grossG: '485.5000', stoneG: '38.2000' }] },
        { status: 400, body: { code: 'validation', field: 'scaleId', message: 'Pick the scale this was weighed on.' } },
      ],
      [{ manifest: [{ kindId: 'CAT-999', count: 1 }] }, { status: 400, body: { code: 'validation', field: 'manifest.0.kindId' } }],
    ];
    for (const [body, expected] of cases) {
      const res = await recordArrival(h, s, 'BATCH-2026-044', body);
      expect(res, JSON.stringify(body)).toMatchObject(expected as object);
    }
    expect(await storedFor(h, s, parcelId)).toEqual({ weighings: 0, rows: 0, audits: 0 });
    expect(await parcelVersion(h, s, 'BATCH-2026-044')).toBe(1);
  });
  it('S2 AC4: the item count comes from the rows; a total sent by the client is ignored', async () => {
    const s = await newParcelShop(h);
    await addHandedParcel(h, s);
    const res = await recordArrival(h, s, 'BATCH-2026-044', { total: 99, manifest: MANIFEST_12.slice(0, 2) });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const read = await h.call('readParcel', { parcelId: 'BATCH-2026-044' }, { session: s.staff });
    expect(read.body.parcel).toMatchObject({ progress: { expected: 7 } });
  });
  it('S2 AC5: a second arrival is refused with "This parcel has already been weighed." and the first stays', async () => {
    const s = await newParcelShop(h);
    const parcelId = await addHandedParcel(h, s);
    expect((await recordArrival(h, s, 'BATCH-2026-044')).status).toBe(200);
    const again = await recordArrival(h, s, 'BATCH-2026-044', {
      weighings: [{ scaleId: 'SC-BENCH', grossG: '100.0000', stoneG: '0' }],
    });
    expect(again).toMatchObject(refused('This parcel has already been weighed.'));
    expect(await storedFor(h, s, parcelId)).toEqual({ weighings: 1, rows: 4, audits: 1 });
  });
  it('S2 AC5 concurrency: two arrivals at once give one success and one "already been weighed", never a conflict', async () => {
    const s = await newParcelShop(h);
    const parcelId = await addHandedParcel(h, s);
    const body = { parcelId: 'BATCH-2026-044', version: 1, weighings: [{ scaleId: 'SC-BENCH', grossG: '485.5000', stoneG: '38.2000' }], manifest: MANIFEST_12 };
    const results = await releaseTogether([
      () => h.call('recordParcelArrival', body, { session: s.staff }),
      () => h.call('recordParcelArrival', body, { session: s.owner }),
    ]);
    const { losers } = expectExactlyOne(results);
    expect(losers).toEqual([refused('This parcel has already been weighed.')]);
    expect(await storedFor(h, s, parcelId)).toEqual({ weighings: 1, rows: 4, audits: 1 });
  });
  it('S2 rule: a stale version is a conflict, a released parcel is refused, and a karigar is forbidden', async () => {
    const s = await newParcelShop(h);
    await addHandedParcel(h, s);
    await h.pool.query(`update parcels set po_ref = 'PO-1' where shop_id = $1 and code = 'BATCH-2026-044'`, [s.shop.shopId]);
    const stale = await h.call(
      'recordParcelArrival',
      { parcelId: 'BATCH-2026-044', version: 1, weighings: [{ scaleId: 'SC-BENCH', grossG: '1.0000', stoneG: '0' }], manifest: MANIFEST_12 },
      { session: s.staff },
    );
    expect(stale.body).toMatchObject({ code: 'conflict' });
    await addHandedParcel(h, s, 'BATCH-2026-050', { status: 'released' });
    expect(await recordArrival(h, s, 'BATCH-2026-050')).toMatchObject(refused('This parcel has been released.'));
    await addHandedParcel(h, s, 'BATCH-2026-051', { status: 'stopped' });
    expect(await recordArrival(h, s, 'BATCH-2026-051')).toMatchObject(refused('This parcel is stopped. Only the owner can start it again.'));
    expect(await recordArrival(h, s, 'BATCH-2026-044', {}, s.karigar)).toMatchObject({ status: 403, body: { code: 'forbidden' } });
    const missing = await h.call(
      'recordParcelArrival',
      { parcelId: 'BATCH-2026-404', version: 1, weighings: [{ scaleId: 'SC-BENCH', grossG: '1.0000', stoneG: '0' }], manifest: MANIFEST_12 },
      { session: s.staff },
    );
    expect(missing).toMatchObject({ status: 404, body: { code: 'not_found', message: 'Parcel BATCH-2026-404 was not found.' } });
  });
  it('S2 rule: the first scale becomes the caller’s remembered scale for the session (EP-14-S9)', async () => {
    const s = await newParcelShop(h);
    await addHandedParcel(h, s);
    await recordArrival(h, s, 'BATCH-2026-044', { weighings: [{ scaleId: 'SC-PLAT', grossG: '485.5000', stoneG: '38.2000' }] });
    const last = await h.call('readMyLastScale', {}, { session: s.staff });
    expect(last.body).toEqual({ ok: true, scaleId: 'SC-PLAT' });
  });
});
