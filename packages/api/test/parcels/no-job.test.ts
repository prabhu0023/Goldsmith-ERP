/**
 * EP-21-S4: a parcel received with no job. Record Parcel arrival without `parcelId` makes the next
 * BATCH-YYYY-NNN for an active karigar, with the PO reference trimmed (blank is null), weighs and
 * lists it in one transaction, and writes parcel_created_without_job. A repeat with the same
 * Idempotency-Key answers the same parcel.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addKarigar, describeDb } from '../db/db-test-helpers.js';
import { releaseTogether } from '../support/concurrency.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { MANIFEST_12, newParcelShop, type ParcelShop, refused, WHOLE_PARCEL } from './parcel-test-helpers.js';
describeDb('EP-21-S4 receive a parcel with no job', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });
  const receive = (s: ParcelShop, body: Record<string, unknown> = {}, idempotencyKey?: string) =>
    h.call('recordParcelArrival', { karigarId: 'KG-02', poRef: 'PO-2026-915', weighings: WHOLE_PARCEL, manifest: MANIFEST_12, ...body }, {
      session: s.staff,
      idempotencyKey,
    });
  const parcelsOf = async (s: ParcelShop) =>
    (
      await h.pool.query<{ code: string; karigar_id: string; job_id: string | null; po_ref: string | null; stage: number; arrived_at: Date }>(
        'select code, karigar_id, job_id, po_ref, stage, arrived_at from parcels where shop_id = $1 order by code',
        [s.shop.shopId],
      )
    ).rows;
  it('S4 AC1: Mahesh Soni’s parcel with PO-2026-915 is a new BATCH-2026-NNN with no job, stage 2 and the server’s arrival time', async () => {
    const s = await newParcelShop(h);
    const res = await receive(s);
    expect(res, JSON.stringify(res.body)).toMatchObject({ status: 200, body: { ok: true, id: 'BATCH-2026-001' } });
    expect(await parcelsOf(s)).toEqual([
      { code: 'BATCH-2026-001', karigar_id: s.karigarId, job_id: null, po_ref: 'PO-2026-915', stage: 2, arrived_at: SERVER_NOW },
    ]);
    const read = await h.call('readParcel', { parcelId: 'BATCH-2026-001' }, { session: s.staff });
    expect(read.body.parcel).toMatchObject({ jobId: null, poRef: 'PO-2026-915', karigar: { id: 'KG-02', name: 'Mahesh Soni' }, stage: 2 });
    const audit = await h.pool.query('select kind, entity_id, after_value from audit_entries where shop_id = $1', [s.shop.shopId]);
    expect(audit.rows).toEqual([
      expect.objectContaining({
        kind: 'parcel_created_without_job',
        entity_id: 'BATCH-2026-001',
        after_value: expect.objectContaining({ karigarId: 'KG-02', poRef: 'PO-2026-915', stage: 2 }),
      }),
    ]);
  });
  it('S4 AC2: with no karigar the server answers "Say which karigar it came from." and stores nothing', async () => {
    const s = await newParcelShop(h);
    const res = await receive(s, { karigarId: undefined });
    expect(res).toMatchObject({ status: 400, body: { code: 'validation', field: 'karigarId', message: 'Say which karigar it came from.' } });
    expect(await parcelsOf(s)).toEqual([]);
  });
  it('S4 AC3: a deactivated karigar is refused, an unknown one is told to pick, and nothing is stored', async () => {
    const s = await newParcelShop(h);
    const gone = await addKarigar(h.pool, s.shop, 'KG-09');
    await h.pool.query(`update karigars set name = 'Ramesh Pal', status = 'deactivated', deactivated_at = now() where id = $1`, [gone]);
    expect(await receive(s, { karigarId: 'KG-09' })).toMatchObject(refused('Ramesh Pal is no longer active. Pick another karigar.'));
    expect(await receive(s, { karigarId: 'KG-404' })).toMatchObject({
      status: 400,
      body: { code: 'validation', field: 'karigarId', message: 'Say which karigar it came from.' },
    });
    expect(await parcelsOf(s)).toEqual([]);
    // The picker lists only active karigars (EP-16-S8).
    const picker = await h.call('listKarigarPicker', {}, { session: s.staff });
    expect(JSON.stringify(picker.body)).not.toContain('KG-09');
  });
  it('S4 AC4: a blank PO reference is stored empty, and a reference over 40 characters is refused', async () => {
    const s = await newParcelShop(h);
    expect((await receive(s, { poRef: '   ' })).status).toBe(200);
    expect((await parcelsOf(s))[0].po_ref).toBeNull();
    expect((await receive(s, { poRef: 'P'.repeat(41) })).body).toMatchObject({ code: 'validation', field: 'poRef' });
    expect((await receive(s, { poRef: '  PO-2026-916  ' })).status).toBe(200);
    expect((await parcelsOf(s)).map((p) => p.po_ref)).toEqual([null, 'PO-2026-916']);
  });
  it('S4 AC5: two arrivals at once get two consecutive codes, no gap and no duplicate', async () => {
    const s = await newParcelShop(h);
    const results = await releaseTogether([() => receive(s), () => receive(s)]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(results.map((r) => r.body.id).sort()).toEqual(['BATCH-2026-001', 'BATCH-2026-002']);
  });
  it('S4 rule: a repeat with the same Idempotency-Key answers the same parcel and makes no second one', async () => {
    const s = await newParcelShop(h);
    const first = await receive(s, {}, 'no-job-arrival-1');
    const again = await receive(s, {}, 'no-job-arrival-1');
    expect(first.body).toEqual({ ok: true, id: 'BATCH-2026-001' });
    expect(again.body).toEqual(first.body);
    expect(await parcelsOf(s)).toHaveLength(1);
  });
  it('S4 rule: a karigar cannot create a parcel this way', async () => {
    const s = await newParcelShop(h);
    expect(await h.call('recordParcelArrival', { karigarId: 'KG-02', weighings: WHOLE_PARCEL, manifest: MANIFEST_12 }, { session: s.karigar }))
      .toMatchObject({ status: 403, body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' } });
    expect(await parcelsOf(s)).toEqual([]);
  });
});
