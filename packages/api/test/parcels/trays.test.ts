/**
 * EP-21-S3: a parcel weighed in trays. Each tray is its own weighing on its own scale, labelled
 * "Tray N" by the server in order; a bad tray is named in the sentence; trays may be added until
 * the first tag, and removed until then too (the last weighing stays); a tray above the scale's capacity is warned, never refused.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { checkWeighingScale } from '../../src/scales/index.js';
import { describeDb } from '../db/db-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import {
  addDraftPiece,
  addHandedParcel,
  auditOf,
  inTx,
  MANIFEST_12,
  newParcelShop,
  type ParcelShop,
  parcelVersion,
  recordArrival,
  refused,
  storedFor,
} from './parcel-test-helpers.js';
const tray = (scaleId: string, grossG: string, stoneG = '0') => ({ scaleId, grossG, stoneG });
describeDb('EP-21-S3 weigh a parcel in trays', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });
  const read = async (s: ParcelShop, code = 'BATCH-2026-044') =>
    (await h.call('readParcel', { parcelId: code }, { session: s.staff })).body.parcel as {
      weighings: Array<{ trayNo: number; label: string; scaleId: string; grossG: string }>;
      totals: { grossG: string; stoneG: string; netG: string };
    };
  it('S3 AC1: 20 trays on the Bench balance are stored as Tray 1 to Tray 20 in order, and the totals are their sum', async () => {
    const s = await newParcelShop(h);
    const parcelId = await addHandedParcel(h, s);
    // 20 trays of 500.0000 g with 10.0000 g of stones: 10 kg in all.
    const trays = Array.from({ length: 20 }, () => tray('SC-BENCH', '500.0000', '10.0000'));
    const res = await recordArrival(h, s, 'BATCH-2026-044', { weighings: trays });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const rows = await h.pool.query<{ position: number; label: string; scale_id: string }>(
      'select position, label, scale_id from parcel_weighings where parcel_id = $1 order by position',
      [parcelId],
    );
    expect(rows.rows.map((r) => r.label)).toEqual(Array.from({ length: 20 }, (_, i) => `Tray ${i + 1}`));
    expect(rows.rows.map((r) => r.position)).toEqual(Array.from({ length: 20 }, (_, i) => i));
    expect(new Set(rows.rows.map((r) => r.scale_id))).toEqual(new Set([s.scaleIds['SC-BENCH']]));
    const parcel = await read(s);
    expect(parcel.weighings.map((w) => w.trayNo)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(parcel.totals).toEqual({ grossG: '10000.0000', stoneG: '200.0000', netG: '9800.0000' });
  });
  it('S3 AC2: Tray 1 on the Platform scale and Tray 2 on the Bench balance keep their scales, and the ceiling counts 100 + 1 half-steps', async () => {
    const s = await newParcelShop(h);
    await addHandedParcel(h, s);
    const res = await recordArrival(h, s, 'BATCH-2026-044', {
      weighings: [tray('SC-PLAT', '2400.0000', '100.0000'), tray('SC-BENCH', '450.0000', '20.0000')],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const parcel = await read(s);
    expect(parcel.weighings.map((w) => [w.label, w.scaleId])).toEqual([
      ['Tray 1', 'SC-PLAT'],
      ['Tray 2', 'SC-BENCH'],
    ]);
    const ceiling = await h.call('computeCeiling', { weighings: parcel.weighings.map((w) => ({ scaleId: w.scaleId })) }, { session: s.staff });
    expect(ceiling.body.ceiling).toMatchObject({ halfSteps: 101, weighings: 2 });
  });
  it('S3 AC3: Tray 14 with stones above its gross is refused with "Tray 14: …" and nothing is stored', async () => {
    const s = await newParcelShop(h);
    const parcelId = await addHandedParcel(h, s);
    const trays = Array.from({ length: 20 }, () => tray('SC-BENCH', '500.0000'));
    trays[13] = tray('SC-BENCH', '95.0000', '120.0000');
    const res = await recordArrival(h, s, 'BATCH-2026-044', { weighings: trays });
    expect(res).toMatchObject(refused('Tray 14: the stones cannot weigh more than everything together.'));
    expect(await storedFor(h, s, parcelId)).toEqual({ weighings: 0, rows: 0, audits: 0 });
  });
  it('S3 AC4: Tray 21 is added before tagging; once a tag is saved, adding is refused', async () => {
    const s = await newParcelShop(h);
    const parcelId = await addHandedParcel(h, s);
    const trays = Array.from({ length: 20 }, () => tray('SC-BENCH', '500.0000'));
    expect((await recordArrival(h, s, 'BATCH-2026-044', { weighings: trays })).status).toBe(200);
    const add = async (weighings: unknown[]) =>
      h.call(
        'addParcelWeighings',
        { parcelId: 'BATCH-2026-044', version: await parcelVersion(h, s, 'BATCH-2026-044'), weighings },
        { session: s.staff },
      );
    const added = await add([tray('SC-BENCH', '120.0000', '4.0000')]);
    expect(added, JSON.stringify(added.body)).toMatchObject({ status: 200, body: { ok: true } });
    const parcel = await read(s);
    expect(parcel.weighings).toHaveLength(21);
    expect(parcel.weighings[20]).toMatchObject({ trayNo: 21, label: 'Tray 21', grossG: '120.0000' });
    expect(await add([tray('SC-BENCH', '0')])).toMatchObject(refused('Tray 22: enter what the tray weighs on the scale.'));
    await addDraftPiece(h, s, parcelId, 'TAG-9101');
    expect(await add([tray('SC-BENCH', '10.0000')])).toMatchObject(refused('Tagging has started. Weighings can no longer change.'));
    expect((await storedFor(h, s, parcelId)).weighings).toBe(21);
  });
  it('S3 AC4: a whole-parcel reading becomes Tray 1 when a tray is added, and a stale version is a conflict', async () => {
    const s = await newParcelShop(h);
    await addHandedParcel(h, s);
    expect((await recordArrival(h, s, 'BATCH-2026-044')).status).toBe(200);
    const version = await parcelVersion(h, s, 'BATCH-2026-044');
    const body = { parcelId: 'BATCH-2026-044', version, weighings: [tray('SC-BENCH', '50.0000')] };
    expect((await h.call('addParcelWeighings', body, { session: s.staff })).status).toBe(200);
    expect((await read(s)).weighings.map((w) => w.label)).toEqual(['Tray 1', 'Tray 2']);
    expect((await h.call('addParcelWeighings', body, { session: s.staff })).body).toMatchObject({ code: 'conflict' });
    expect(await parcelVersion(h, s, 'BATCH-2026-044')).toBe(version + 1);
  });
  it('S3 remove: a mistyped Tray 2 of 3 is removed before tagging, the rest are relabelled, and the audit holds the removed tray', async () => {
    const s = await newParcelShop(h);
    const parcelId = await addHandedParcel(h, s);
    const trays = [tray('SC-BENCH', '100.0000'), tray('SC-BENCH', '999.0000', '9.0000'), tray('SC-PLAT', '300.0000')];
    const arrived = await recordArrival(h, s, 'BATCH-2026-044', { weighings: trays });
    expect(arrived.status, JSON.stringify(arrived.body)).toBe(200);
    const remove = async (trayNo: number, version?: number) =>
      h.call(
        'removeParcelWeighing',
        { parcelId: 'BATCH-2026-044', version: version ?? (await parcelVersion(h, s, 'BATCH-2026-044')), trayNo },
        { session: s.staff },
      );
    expect(await remove(4)).toMatchObject(refused('Pick a tray this parcel was weighed in.'));
    const version = await parcelVersion(h, s, 'BATCH-2026-044');
    expect(await remove(2)).toEqual({ status: 200, body: { ok: true } });
    expect(await remove(1, version)).toMatchObject({ body: { code: 'conflict' } });
    const parcel = await read(s);
    expect(parcel.weighings.map((w) => [w.trayNo, w.label, w.scaleId, w.grossG])).toEqual([
      [1, 'Tray 1', 'SC-BENCH', '100.0000'],
      [2, 'Tray 2', 'SC-PLAT', '300.0000'],
    ]);
    expect(parcel.totals.grossG).toBe('400.0000');
    const removed = (await auditOf(h, s, 'BATCH-2026-044')).filter((e) => e.kind === 'parcel_weighing_removed');
    expect(removed.map(({ before, after }) => ({ before, after }))).toEqual([
      {
        before: { weighingCount: 3, weighing: { trayNo: 2, label: 'Tray 2', scaleId: 'SC-BENCH', grossG: 9_990_000, stoneG: 90_000 } },
        after: { weighingCount: 2, weighing: null },
      },
    ]);
    expect((await remove(2)).status).toBe(200);
    expect((await read(s)).weighings.map((w) => w.label)).toEqual(['Whole parcel']);
    expect(await remove(1)).toMatchObject(refused('A parcel keeps at least one weighing.'));
    expect((await h.call('addParcelWeighings', { parcelId: 'BATCH-2026-044', version: await parcelVersion(h, s, 'BATCH-2026-044'), weighings: [tray('SC-BENCH', '5.0000')] }, { session: s.staff })).status).toBe(200);
    await addDraftPiece(h, s, parcelId, 'TAG-9101');
    expect(await remove(2)).toMatchObject(refused('Tagging has started. Weighings can no longer change.'));
    expect((await storedFor(h, s, parcelId)).weighings).toBe(2);
  });
  it('S3 AC5: a tray above the Bench balance’s 600 g gets the capacity warning on the server and is not refused', async () => {
    const s = await newParcelShop(h);
    await addHandedParcel(h, s);
    const check = await inTx(h, s, (tx, ctx) => checkWeighingScale(tx, ctx, 'SC-BENCH', 7_000_000));
    expect(check.warning).toBe('The bench balance takes up to 600 g.');
    const res = await recordArrival(h, s, 'BATCH-2026-044', { weighings: [tray('SC-BENCH', '700.0000'), tray('SC-BENCH', '100.0000')], manifest: MANIFEST_12 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });
});
