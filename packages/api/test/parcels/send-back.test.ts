/**
 * EP-21-S9: send a tag back for re-tag. TAG-9110 on BATCH-2026-043 was tagged by Deepak Rao at
 * 14.8500 g and checked; Rajesh sends it back. A send-back removes the check and names who asked;
 * any later save of the piece clears both the check and the send-back (FR-21-11). The live
 * delivery to Deepak (S9 AC2) is in live-tagging.test.ts.
 */
import { PARCEL_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import {
  addCheck,
  addDraftPiece,
  addStaff,
  auditOf,
  KINDS,
  newParcelShop,
  type ParcelShop,
  pieceVersion,
  refused,
  setParcelStatus,
  weighedParcel,
} from './parcel-test-helpers.js';
const P43 = 'BATCH-2026-043';
const RING = {
  parcelId: P43,
  tagNo: 'TAG-9110',
  kindId: KINDS.kada.code,
  name: 'Jadau Uncut Emerald Cocktail Ring',
  grossG: '14.8300',
  stoneG: '1.2000',
  scaleId: 'SC-BENCH',
};
describeDb('EP-21-S9 send a tag back for re-tag', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true });
  });
  afterAll(async () => {
    await h?.close();
  });
  /** BATCH-2026-043 with the ring TAG-9110 tagged by Deepak at 14.8500 g, checked; returns the parcel uuid. */
  const checkedRing = async (s: ParcelShop): Promise<string> => {
    const parcelId = await weighedParcel(h, s, P43);
    await addDraftPiece(h, s, parcelId, 'TAG-9110', {
      categoryCode: KINDS.kada.code,
      grossUnits: 148_500,
      stoneUnits: 12_000,
      taggedByName: 'Deepak Rao',
    });
    await addCheck(h, s, parcelId, 'TAG-9110');
    return parcelId;
  };
  const sendBack = async (s: ParcelShop, body: Record<string, unknown> = {}) =>
    h.call('sendTagBack', { parcelId: P43, tagNo: 'TAG-9110', version: await pieceVersion(h, s, 'TAG-9110'), ...body }, { session: s.staff });
  const ringRow = async (parcelId: string) =>
    (
      await h.pool.query(
        `select p.retag_requested_by, p.retag_requested_by_name, p.retag_requested_at, p.retag_reason, p.gross_units,
                exists (select 1 from parcel_qc_ticks t where t.piece_id = p.id) as checked
           from pieces p where p.parcel_id = $1 and p.tag_no = 'TAG-9110'`,
        [parcelId],
      )
    ).rows[0];
  it('S9 AC1: Rajesh sends TAG-9110 back with a reason: the check row goes, he is named with the reason, and the checked count drops by one', async () => {
    const s = await newParcelShop(h);
    const parcelId = await checkedRing(s);
    const checked = async () =>
      ((await h.call('readParcel', { parcelId: P43 }, { session: s.staff })).body.parcel as { progress: { checked: number } }).progress.checked;
    expect(await checked()).toBe(1);
    expect(await sendBack(s, { reason: '  Re-weigh, scale differs by 20 mg ' })).toEqual({ status: 200, body: { ok: true } });
    expect(await ringRow(parcelId)).toEqual({
      retag_requested_by: s.staffId,
      retag_requested_by_name: 'Rajesh Verma',
      retag_requested_at: SERVER_NOW,
      retag_reason: 'Re-weigh, scale differs by 20 mg',
      gross_units: 148_500,
      checked: false,
    });
    expect(await checked()).toBe(0);
    const read = await h.call('readParcel', { parcelId: P43 }, { session: s.staff });
    expect((read.body.parcel as { pieces: Array<Record<string, unknown>> }).pieces[0]).toMatchObject({
      tagNo: 'TAG-9110',
      taggedByName: 'Deepak Rao',
      retag: { byName: 'Rajesh Verma', at: SERVER_NOW.toISOString(), reason: 'Re-weigh, scale differs by 20 mg' },
    });
    const [entry] = await auditOf(h, s, 'TAG-9110');
    expect(entry).toMatchObject({
      kind: 'tag_sent_back',
      reference: P43,
      actor_name: 'Rajesh Verma',
      before: { checked: true, retagRequestedBy: null },
      after: { checked: false, retagRequestedBy: 'Rajesh Verma', reason: 'Re-weigh, scale differs by 20 mg', taggedBy: 'Deepak Rao' },
    });
  });
  it('S9 AC3: re-tagging at 14.8300 g clears the check and the send-back, and the audit shows 148500 before and 148300 after (epic AC5)', async () => {
    const s = await newParcelShop(h);
    const parcelId = await checkedRing(s);
    // Any save clears the check (FR-21-11).
    const retag = await h.call('updateTag', { ...RING, version: await pieceVersion(h, s, 'TAG-9110') }, { session: s.staff });
    expect(retag).toEqual({ status: 200, body: { ok: true } });
    expect(await ringRow(parcelId)).toMatchObject({ gross_units: 148_300, checked: false });
    const [entry] = await auditOf(h, s, 'TAG-9110');
    expect(entry).toMatchObject({
      kind: 'tag_saved',
      reference: P43,
      before: { grossG: 148_500, checked: true },
      after: { grossG: 148_300, checked: false, checkCleared: true },
    });
    // A sent-back piece saved again loses its send-back and needs checking again.
    await addCheck(h, s, parcelId, 'TAG-9110');
    expect((await sendBack(s, { reason: 'Once more' })).status).toBe(200);
    const again = await h.call('updateTag', { ...RING, grossG: '14.8400', version: await pieceVersion(h, s, 'TAG-9110') }, { session: s.staff });
    expect(again.status).toBe(200);
    expect(await ringRow(parcelId)).toEqual({
      retag_requested_by: null,
      retag_requested_by_name: null,
      retag_requested_at: null,
      retag_reason: null,
      gross_units: 148_400,
      checked: false,
    });
  });
  it('S9 rule (user decision): a sent-back piece is refused a check until it is re-tagged, even at the matching weight', async () => {
    const s = await newParcelShop(h);
    const parcelId = await checkedRing(s);
    expect((await sendBack(s, { reason: 'Re-weigh' })).status).toBe(200);
    const check = (reweighG: string) =>
      h.call('qcTick', { parcelId: P43, tagNo: 'TAG-9110', reweighG, scaleAgrees: true, hallmark: true, deductions: true }, { session: s.staff });
    expect(await check('14.8500')).toMatchObject(refused('This piece was sent back. Re-tag it before checking.'));
    expect(await ringRow(parcelId)).toMatchObject({ checked: false });
    expect((await h.call('updateTag', { ...RING, version: await pieceVersion(h, s, 'TAG-9110') }, { session: s.staff })).status).toBe(200);
    expect(await check('14.8300')).toEqual({ status: 200, body: { ok: true } });
    expect(await ringRow(parcelId)).toMatchObject({ checked: true, retag_requested_at: null });
  });
  it('S9 AC5: on a stopped or released parcel the send-back is refused with the stopped or released sentence', async () => {
    const s = await newParcelShop(h);
    const parcelId = await checkedRing(s);
    await setParcelStatus(h, s, P43, 'stopped');
    expect(await sendBack(s)).toMatchObject(refused('This parcel is stopped. Only the owner can start it again.'));
    await setParcelStatus(h, s, P43, 'released');
    expect(await sendBack(s)).toMatchObject(refused('This parcel has been released.'));
    expect(await ringRow(parcelId)).toMatchObject({ retag_requested_by: null, checked: true });
  });
  it('S9 rule: no reason is stored as none, a stale version is a conflict, a reason over 300 characters is refused', async () => {
    const s = await newParcelShop(h);
    const parcelId = await checkedRing(s);
    expect(await sendBack(s, { reason: 'x'.repeat(301) })).toMatchObject({ status: 400, body: { code: 'validation', field: 'reason' } });
    expect(await sendBack(s, { version: 9 })).toMatchObject({ body: { code: 'conflict' } });
    expect((await sendBack(s, { reason: '   ' })).status).toBe(200);
    expect(await ringRow(parcelId)).toMatchObject({ retag_requested_by_name: 'Rajesh Verma', retag_reason: null });
    expect(await h.call('sendTagBack', { parcelId: P43, tagNo: 'TAG-0001', version: 1 }, { session: s.staff })).toMatchObject(
      refused('TAG-0001 is not in this parcel.'),
    );
  });
  it('QC permission: a staff member without QC is refused a send-back, and the check and the piece stay as they were; the owner and QC-on staff may send back', async () => {
    const s = await newParcelShop(h);
    const parcelId = await checkedRing(s);
    const normal = await addStaff(h, s);
    const body = async () => ({ parcelId: P43, tagNo: 'TAG-9110', version: await pieceVersion(h, s, 'TAG-9110') });
    expect(await h.call('sendTagBack', await body(), { session: normal.session })).toEqual(refused(PARCEL_MESSAGES.qcNotAllowed));
    expect(await ringRow(parcelId)).toMatchObject({ retag_requested_by: null, checked: true });
    expect(await auditOf(h, s, 'TAG-9110')).toEqual([]);
    expect(await h.call('sendTagBack', await body(), { session: s.owner })).toEqual({ status: 200, body: { ok: true } });
    expect(await ringRow(parcelId)).toMatchObject({ retag_requested_by_name: 'Sanjay Seth', checked: false });
    const qc = await addStaff(h, s, 'Meena Iyer', true);
    expect(await h.call('sendTagBack', await body(), { session: qc.session })).toEqual({ status: 200, body: { ok: true } });
    expect(await ringRow(parcelId)).toMatchObject({ retag_requested_by: qc.id });
  });
});
