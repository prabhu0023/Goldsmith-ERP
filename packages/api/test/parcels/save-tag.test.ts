/**
 * EP-21-S6: tag one item with nothing pre-filled. The piece is stored as typed, as a draft, with
 * who tagged it and when from the server; no weight is ever filled in; progress is counted in
 * pieces; the save emits "Tag saved on a shared parcel" to the parcel's channel and moves the
 * stage to 3 with the last item.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addPurity } from '../reference/reference-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import {
  addDraftPieces,
  addHandedParcel,
  KINDS,
  MANIFEST_12,
  newParcelShop,
  recordArrival,
  SEVEN_TAGGED,
  saveTag,
  TAG_9108,
} from './parcel-test-helpers.js';
describeDb('EP-21-S6 tag one item', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true });
  });
  afterAll(async () => {
    await h?.close();
  });
  const read = async (session: string, parcelId = 'BATCH-2026-044') => {
    const res = await h.call('readParcel', { parcelId }, { session });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body.parcel as {
      stage: number;
      progress: { tagged: number; expected: number };
      netSoFarG: string;
      manifest: Array<{ kind: string; left: number }>;
      pieces: Array<Record<string, unknown>>;
    };
  };
  it('S6 AC2: TAG-9108 is stored as typed, as a draft by Rajesh on tray 3, and reads back with net 78.4000 g', async () => {
    const s = await newParcelShop(h);
    const parcelId = await addHandedParcel(h, s);
    const trays = [
      { scaleId: 'SC-BENCH', grossG: '200.0000', stoneG: '10.0000' },
      { scaleId: 'SC-BENCH', grossG: '150.0000', stoneG: '10.0000' },
      { scaleId: 'SC-BENCH', grossG: '135.5000', stoneG: '18.2000' },
    ];
    expect((await recordArrival(h, s, 'BATCH-2026-044', { weighings: trays })).status).toBe(200);
    await addPurity(h.pool, s.shop, { code: 'PUR-001', label: '22K (916)', fineness: 916 });
    const res = await saveTag(h, s, { huid: '4T71M9', purityId: 'PUR-001', size: '28 inches', trayNo: 3 });
    expect(res).toEqual({ status: 200, body: { ok: true, id: 'TAG-9108' } });
    const { rows } = await h.pool.query(
      `select p.status, p.name, p.kind, p.huid, p.purity, p.size, p.gross_units, p.stone_units, p.tagged_by, p.tagged_by_name, p.tagged_at,
              p.job_id, p.made_by_id, p.value_inr, w.position as tray_position
         from pieces p left join parcel_weighings w on w.id = p.tray_weighing_id
        where p.parcel_id = $1`,
      [parcelId],
    );
    expect(rows).toEqual([
      {
        status: 'draft',
        name: 'Chettinad Temple Nakshi Long Haram',
        kind: KINDS.haram.name,
        huid: '4T71M9',
        purity: '22K (916)',
        size: '28 inches',
        gross_units: 845_000,
        stone_units: 61_000,
        tagged_by: s.staffId,
        tagged_by_name: 'Rajesh Verma',
        tagged_at: SERVER_NOW,
        job_id: null,
        made_by_id: s.karigarId,
        value_inr: null,
        tray_position: 2,
      },
    ]);
    const parcel = await read(s.staff);
    expect(parcel.pieces).toEqual([
      expect.objectContaining({
        tagNo: 'TAG-9108',
        itemNo: 1,
        kindId: KINDS.haram.code,
        purityId: 'PUR-001',
        grossG: '84.5000',
        stoneG: '6.1000',
        netG: '78.4000',
        scaleId: 'SC-BENCH',
        trayNo: 3,
        taggedByName: 'Rajesh Verma',
        checked: false,
        retag: null,
        photoFileIds: [],
        version: 1,
      }),
    ]);
  });
  it('S6 rule: on a parcel weighed in trays the tray must be one of its weighings', async () => {
    const s = await newParcelShop(h);
    await addHandedParcel(h, s);
    const two = [
      { scaleId: 'SC-BENCH', grossG: '200.0000', stoneG: '10.0000' },
      { scaleId: 'SC-BENCH', grossG: '150.0000', stoneG: '10.0000' },
    ];
    await recordArrival(h, s, 'BATCH-2026-044', { weighings: two });
    const wrongTray = { status: 400, body: { code: 'validation', field: 'trayNo', message: 'Pick a tray this parcel was weighed in.' } };
    expect(await saveTag(h, s, { trayNo: 3 })).toEqual(wrongTray);
    expect(await saveTag(h, s)).toEqual(wrongTray);
    expect((await saveTag(h, s, { trayNo: 2 })).status).toBe(200);
  });
  it('S6 AC3: no weight is filled in for the server: a missing gross or stones is a validation refusal', async () => {
    const s = await newParcelShop(h);
    await addHandedParcel(h, s);
    await recordArrival(h, s, 'BATCH-2026-044');
    const { grossG: _g, ...noGross } = TAG_9108;
    expect(await h.call('saveTag', noGross, { session: s.staff })).toMatchObject({ status: 400, body: { code: 'validation', field: 'grossG' } });
    const { stoneG: _s, ...noStones } = TAG_9108;
    expect(await h.call('saveTag', noStones, { session: s.staff })).toMatchObject({ status: 400, body: { code: 'validation', field: 'stoneG' } });
    const { rows } = await h.pool.query('select 1 from pieces where shop_id = $1', [s.shop.shopId]);
    expect(rows).toEqual([]);
  });
  it('S6 AC4: after the 8th save the progress reads 8 of 12, counted in pieces, with the pure gold summed from the saved tags', async () => {
    const s = await newParcelShop(h);
    const parcelId = await addHandedParcel(h, s);
    await recordArrival(h, s, 'BATCH-2026-044');
    await addDraftPieces(h, s, parcelId, SEVEN_TAGGED);
    expect((await saveTag(h, s)).status).toBe(200);
    const parcel = await read(s.staff);
    expect(parcel.progress).toMatchObject({ tagged: 8, expected: 12 });
    // 8 pieces of 84.5000 − 6.1000 = 78.4000 g each.
    expect(parcel.netSoFarG).toBe('627.2000');
    expect(parcel.manifest.find((r) => r.kind === KINDS.haram.name)).toMatchObject({ left: 0 });
    expect(parcel.pieces.find((p) => p.tagNo === 'TAG-9108')).toMatchObject({ itemNo: 8 });
  });
  it('S6 AC5: the save records "Tag saved on a shared parcel" for parcel:BATCH-2026-044 except Rajesh, and the 12th tag moves the stage to 3', async () => {
    const s = await newParcelShop(h);
    const parcelId = await addHandedParcel(h, s);
    await recordArrival(h, s, 'BATCH-2026-044', { manifest: MANIFEST_12 });
    const eleven = [...SEVEN_TAGGED, KINDS.kada.code, KINDS.kada.code, KINDS.kada.code, KINDS.pendant.code];
    await addDraftPieces(h, s, parcelId, eleven);
    expect((await read(s.staff)).stage).toBe(2);
    expect((await saveTag(h, s, { tagNo: 'TAG-9112' })).status).toBe(200);
    const { rows } = await h.pool.query(
      `select topic, entity_type, entity_id, entity_version, audience from outbox_events where shop_id = $1 and topic = 'tag.saved'`,
      [s.shop.shopId],
    );
    expect(rows).toEqual([
      {
        topic: 'tag.saved',
        entity_type: 'piece',
        entity_id: 'TAG-9112',
        entity_version: 1,
        audience: { channels: ['parcel:BATCH-2026-044'], exceptUserId: s.staffId },
      },
    ]);
    expect((await read(s.staff)).stage).toBe(3);
  });
  it('S6 rule: a repeat with the same Idempotency-Key answers the same tag and stores one piece', async () => {
    const s = await newParcelShop(h);
    await addHandedParcel(h, s);
    await recordArrival(h, s, 'BATCH-2026-044');
    const first = await h.call('saveTag', TAG_9108, { session: s.staff, idempotencyKey: 'tag-9108-once' });
    const again = await h.call('saveTag', TAG_9108, { session: s.staff, idempotencyKey: 'tag-9108-once' });
    expect(first).toEqual({ status: 200, body: { ok: true, id: 'TAG-9108' } });
    expect(again).toEqual(first);
    const { rows } = await h.pool.query('select 1 from pieces where shop_id = $1', [s.shop.shopId]);
    expect(rows).toHaveLength(1);
  });
});
