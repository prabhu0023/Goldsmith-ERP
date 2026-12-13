/**
 * EP-21-S8: the three quality checks on BATCH-2026-043, whose nine pieces end with TAG-9110
 * "Jadau Uncut Emerald Cocktail Ring" at 14.8500 g. The re-weigh is compared exactly in integer
 * units; all three parts must be true; one check row per piece, and a repeat changes nothing.
 * The release rule itself is EP-23's, which calls assertEveryPieceChecked.
 */
import { DomainError, PARCEL_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { assertEveryPieceChecked } from '../../src/parcels/index.js';
import { describeDb } from '../db/db-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import {
  addCheck,
  addDraftPiece,
  addDraftPieces,
  addStaff,
  inTx,
  KINDS,
  newParcelShop,
  type ParcelShop,
  refused,
  saveTag,
  weighedParcel,
} from './parcel-test-helpers.js';
const P43 = 'BATCH-2026-043';
const EIGHT = [KINDS.haram.code, KINDS.haram.code, KINDS.haram.code, KINDS.haram.code, KINDS.choker.code, KINDS.choker.code, KINDS.choker.code, KINDS.kada.code];
const ALL_YES = { scaleAgrees: true, hallmark: true, deductions: true };
describeDb('EP-21-S8 the three quality checks', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true });
  });
  afterAll(async () => {
    await h?.close();
  });
  /** BATCH-2026-043 weighed, with TAG-9101 to TAG-9108 and the ring TAG-9110 (14.8500 g). */
  const nine = async (s: ParcelShop): Promise<string> => {
    const parcelId = await weighedParcel(h, s, P43);
    await addDraftPieces(h, s, parcelId, EIGHT);
    await addDraftPiece(h, s, parcelId, 'TAG-9110', { categoryCode: KINDS.kada.code, grossUnits: 148_500, stoneUnits: 12_000 });
    return parcelId;
  };
  const check = (s: ParcelShop, tagNo: string, reweighG: string, parts = ALL_YES, session = s.staff) =>
    h.call('qcTick', { parcelId: P43, tagNo, reweighG, ...parts }, { session });
  const ticks = async (parcelId: string) =>
    (await h.pool.query<{ n: number }>('select count(*)::int as n from parcel_qc_ticks where parcel_id = $1', [parcelId])).rows[0].n;
  it('S8 AC1: a re-weigh of 14.8300 g against the tag\'s 14.8500 g is refused with the 20 mg sentence; 14.8500 g is accepted', async () => {
    const s = await newParcelShop(h);
    const parcelId = await nine(s);
    expect(await check(s, 'TAG-9110', '14.8300')).toMatchObject(refused('Differs by 20 mg. Send the tag back to be weighed again.'));
    expect(await ticks(parcelId)).toBe(0);
    expect(await check(s, 'TAG-9110', '14.8500')).toEqual({ status: 200, body: { ok: true } });
  });
  it('S8 AC2: the check row holds the three parts, Rajesh and the server time, and the read shows 4 of 9 checked', async () => {
    const s = await newParcelShop(h);
    const parcelId = await nine(s);
    for (const tag of ['TAG-9101', 'TAG-9102', 'TAG-9103']) await addCheck(h, s, parcelId, tag);
    expect((await check(s, 'TAG-9110', '14.8500')).status).toBe(200);
    const { rows } = await h.pool.query(
      `select t.scale_agrees, t.hallmark, t.deductions, t.checked_by, t.checked_by_name, t.checked_at, t.reweigh_units, t.position
         from parcel_qc_ticks t join pieces p on p.id = t.piece_id where p.tag_no = 'TAG-9110' and t.parcel_id = $1`,
      [parcelId],
    );
    expect(rows).toEqual([
      {
        scale_agrees: true,
        hallmark: true,
        deductions: true,
        checked_by: s.staffId,
        checked_by_name: 'Rajesh Verma',
        checked_at: SERVER_NOW,
        reweigh_units: 148_500,
        position: 3,
      },
    ]);
    const read = await h.call('readParcel', { parcelId: P43 }, { session: s.staff });
    const parcel = read.body.parcel as { progress: { tagged: number; checked: number }; pieces: Array<{ tagNo: string; checked: boolean }> };
    expect(parcel.progress).toMatchObject({ tagged: 9, checked: 4 });
    expect(parcel.pieces.find((p) => p.tagNo === 'TAG-9110')?.checked).toBe(true);
    const ring = parcel.pieces.find((p) => p.tagNo === 'TAG-9110') as unknown as { check: unknown };
    expect(ring.check).toEqual({
      byName: 'Rajesh Verma',
      at: SERVER_NOW.toISOString(),
      reweighG: '14.8500',
      scaleAgrees: true,
      hallmark: true,
      noHallmark: false,
      deductions: true,
    });
    // A check stored without who, when and the re-weigh (older rows, test helper) reads with nulls there.
    expect((parcel.pieces.find((p) => p.tagNo === 'TAG-9101') as unknown as { check: unknown }).check).toEqual({
      byName: null,
      at: null,
      reweighG: null,
      scaleAgrees: true,
      hallmark: true,
      noHallmark: false,
      deductions: true,
    });
    expect((parcel.pieces.find((p) => p.tagNo === 'TAG-9104') as unknown as { check: unknown }).check).toBeNull();
    const audit = await h.pool.query(
      `select kind, entity_id, reference, after_value from audit_entries where shop_id = $1 and kind = 'qc_checked'`,
      [s.shop.shopId],
    );
    expect(audit.rows).toEqual([
      {
        kind: 'qc_checked',
        entity_id: 'TAG-9110',
        reference: P43,
        after_value: { checked: true, scaleAgrees: true, hallmark: true, noHallmark: false, deductions: true, reweighG: 148_500 },
      },
    ]);
  });
  it('QC permission: a staff member without QC can tag but is refused a check with the domain sentence, and nothing is stored', async () => {
    const s = await newParcelShop(h);
    const parcelId = await nine(s);
    const normal = await addStaff(h, s);
    expect(await check(s, 'TAG-9110', '14.8500', ALL_YES, normal.session)).toEqual(refused(PARCEL_MESSAGES.qcNotAllowed));
    expect(await ticks(parcelId)).toBe(0);
    // The refusal comes before any parcel or piece check, so a wrong piece gets the same sentence.
    expect(await check(s, 'TAG-0000', '1.0000', ALL_YES, normal.session)).toEqual(refused(PARCEL_MESSAGES.qcNotAllowed));
  });
  it('QC permission: the same staff member can still tag a piece', async () => {
    const s = await newParcelShop(h);
    await weighedParcel(h, s);
    const normal = await addStaff(h, s);
    expect((await saveTag(h, s, {}, normal.session)).status).toBe(200);
  });
  it('QC permission: the owner may check; a staff member the owner switches QC on for may check, and loses it when it is switched off', async () => {
    const s = await newParcelShop(h);
    const parcelId = await nine(s);
    expect((await check(s, 'TAG-9101', '1.0000', ALL_YES, s.owner)).status).not.toBe(403);
    const qc = await addStaff(h, s, 'Deepak Rao', true);
    expect(await check(s, 'TAG-9110', '14.8500', ALL_YES, qc.session)).toEqual({ status: 200, body: { ok: true } });
    await h.pool.query('update users set can_qc = false where id = $1', [qc.id]);
    expect(await check(s, 'TAG-9101', '1.0000', ALL_YES, qc.session)).toEqual(refused(PARCEL_MESSAGES.qcNotAllowed));
    expect(await ticks(parcelId)).toBe(1);
  });
  it('S8 AC3: a check with any of the three parts false is refused with "Confirm all three checks first." and nothing is stored', async () => {
    const s = await newParcelShop(h);
    const parcelId = await nine(s);
    for (const part of ['scaleAgrees', 'hallmark', 'deductions'] as const) {
      expect(await check(s, 'TAG-9110', '14.8500', { ...ALL_YES, [part]: false }), part).toMatchObject(refused('Confirm all three checks first.'));
    }
    expect(await ticks(parcelId)).toBe(0);
  });
  it('a piece with no hallmark (no HUID) is checked like any other, with no warning; the row, the read and the audit entry say there was none', async () => {
    const s = await newParcelShop(h);
    const parcelId = await nine(s);
    const huid = await h.pool.query(`select huid from pieces where tag_no = 'TAG-9110' and shop_id = $1`, [s.shop.shopId]);
    expect(huid.rows).toEqual([{ huid: null }]);
    expect(await check(s, 'TAG-9110', '14.8500', { ...ALL_YES, noHallmark: true } as typeof ALL_YES)).toEqual({ status: 200, body: { ok: true } });
    expect(await ticks(parcelId)).toBe(1);
    const row = await h.pool.query(`select hallmark, no_hallmark from parcel_qc_ticks where parcel_id = $1`, [parcelId]);
    expect(row.rows).toEqual([{ hallmark: true, no_hallmark: true }]);
    const read = await h.call('readParcel', { parcelId: P43 }, { session: s.staff });
    const pieces = (read.body.parcel as { pieces: Array<{ tagNo: string; check: { noHallmark: boolean; hallmark: boolean } | null }> }).pieces;
    expect(pieces.find((p) => p.tagNo === 'TAG-9110')?.check).toMatchObject({ hallmark: true, noHallmark: true });
    const audit = await h.pool.query(`select after_value from audit_entries where shop_id = $1 and kind = 'qc_checked'`, [s.shop.shopId]);
    expect(audit.rows[0].after_value).toMatchObject({ hallmark: true, noHallmark: true });
  });
  it('S8 AC4: with 8 of 9 checked the release rule refuses with "Check every piece before releasing the parcel."; with 9 it passes', async () => {
    const s = await newParcelShop(h);
    const parcelId = await nine(s);
    for (let n = 1; n <= 8; n += 1) await addCheck(h, s, parcelId, `TAG-910${n}`);
    await expect(inTx(h, s, (tx, ctx) => assertEveryPieceChecked(tx, ctx, parcelId))).rejects.toThrow(
      new DomainError('Check every piece before releasing the parcel.'),
    );
    await addCheck(h, s, parcelId, 'TAG-9110');
    await expect(inTx(h, s, (tx, ctx) => assertEveryPieceChecked(tx, ctx, parcelId))).resolves.toBeUndefined();
  });
  it('S8 AC5: the same check sent twice leaves one row and one audit entry, and the second call succeeds', async () => {
    const s = await newParcelShop(h);
    const parcelId = await nine(s);
    expect((await check(s, 'TAG-9110', '14.8500')).status).toBe(200);
    expect(await check(s, 'TAG-9110', '14.8500', ALL_YES, s.owner)).toEqual({ status: 200, body: { ok: true } });
    expect(await ticks(parcelId)).toBe(1);
    const { rows } = await h.pool.query(`select 1 from audit_entries where shop_id = $1 and kind = 'qc_checked'`, [s.shop.shopId]);
    expect(rows).toHaveLength(1);
  });
  it('S8 rule: a piece of another parcel is "not in this parcel", and a karigar may not check', async () => {
    const s = await newParcelShop(h);
    await nine(s);
    const other = await weighedParcel(h, s, 'BATCH-2026-044');
    await addDraftPiece(h, s, other, 'TAG-9200');
    expect(await check(s, 'TAG-9200', '84.5000')).toMatchObject(refused('TAG-9200 is not in this parcel.'));
    expect(await check(s, 'TAG-0000', '84.5000')).toMatchObject(refused('TAG-0000 is not in this parcel.'));
    expect(await check(s, 'TAG-9110', '14.8500', ALL_YES, s.karigar)).toMatchObject({ status: 403, body: { code: 'forbidden' } });
  });
});
