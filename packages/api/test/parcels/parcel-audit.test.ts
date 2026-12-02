/**
 * EP-21-S14 (arrival part): the arrival writes one entry in its transaction, by the caller at the
 * server time, with the weighing in integer units on the Bench balance and the four manifest rows.
 * Adding trays writes parcel_weighing_added with the count before.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { addHandedParcel, KINDS, newParcelShop, parcelVersion, recordArrival } from './parcel-test-helpers.js';
interface AuditRow {
  kind: string;
  entity_type: string;
  entity_id: string;
  actor_name: string;
  actor_role: string;
  at: Date;
  before_value: unknown;
  after_value: Record<string, unknown>;
}
describeDb('EP-21-S14 audit of arrival', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });
  const audits = async (shopId: string) =>
    (
      await h.pool.query<AuditRow>(
        `select kind, entity_type, entity_id, actor_name, actor_role, at, before_value, after_value
           from audit_entries where shop_id = $1 order by at, kind`,
        [shopId],
      )
    ).rows;
  it('S14 AC1: Rajesh’s arrival of BATCH-2026-044 writes one parcel_arrival_recorded with 4855000 / 382000 on the Bench balance and four rows', async () => {
    const s = await newParcelShop(h);
    await addHandedParcel(h, s);
    expect((await recordArrival(h, s, 'BATCH-2026-044')).status).toBe(200);
    const rows = await audits(s.shop.shopId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: 'parcel_arrival_recorded',
      entity_type: 'parcel',
      entity_id: 'BATCH-2026-044',
      actor_name: 'Rajesh Verma',
      actor_role: 'staff',
      at: SERVER_NOW,
      before_value: null,
    });
    expect(rows[0].after_value).toEqual({
      stage: 2,
      weighings: [{ label: 'Whole parcel', scaleId: 'SC-BENCH', grossG: 4_855_000, stoneG: 382_000 }],
      manifest: [
        { kindId: KINDS.haram.code, kind: KINDS.haram.name, count: 4 },
        { kindId: KINDS.choker.code, kind: KINDS.choker.name, count: 3 },
        { kindId: KINDS.kada.code, kind: KINDS.kada.name, count: 4 },
        { kindId: KINDS.pendant.code, kind: KINDS.pendant.name, count: 1 },
      ],
    });
  });
  it('S14 AC1: an added tray writes parcel_weighing_added with the weighing count before and the tray after', async () => {
    const s = await newParcelShop(h);
    await addHandedParcel(h, s);
    expect((await recordArrival(h, s, 'BATCH-2026-044')).status).toBe(200);
    const res = await h.call(
      'addParcelWeighings',
      {
        parcelId: 'BATCH-2026-044',
        version: await parcelVersion(h, s, 'BATCH-2026-044'),
        weighings: [{ scaleId: 'SC-PLAT', grossG: '1200.0000', stoneG: '15.0000' }],
      },
      { session: s.owner },
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const added = (await audits(s.shop.shopId)).filter((r) => r.kind === 'parcel_weighing_added');
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ entity_id: 'BATCH-2026-044', actor_name: 'Sanjay Seth', before_value: { weighingCount: 1 } });
    expect(added[0].after_value).toEqual({
      weighingCount: 2,
      weighings: [{ label: 'Tray 2', scaleId: 'SC-PLAT', grossG: 12_000_000, stoneG: 150_000 }],
    });
  });
});
