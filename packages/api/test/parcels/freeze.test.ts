/**
 * EP-21-S13 on the server: a stopped parcel refuses new tags, re-tags, checks and send-backs, and
 * a released one refuses them with its own sentence, all checked against the locked parcel row.
 * The one exception is the owner's re-check: while `resolution` is `rechecking`, only an Update
 * Tag of the piece named in `recheck_piece_id` goes through, and it clears both. The stop is a
 * raised problem (EP-24's raiseProblem); the re-checks and the released state are seeded by SQL.
 * The live freeze (S13 AC2) is in live-tagging.test.ts.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import {
  addDraftPieces,
  auditOf,
  KINDS,
  newParcelShop,
  type ParcelShop,
  pieceVersion,
  refused,
  saveTag,
  setParcelStatus,
  TAG_9108,
  weighedParcel,
} from './parcel-test-helpers.js';
const STOPPED = 'This parcel is stopped. Only the owner can start it again.';
const RELEASED = 'This parcel has been released.';
describeDb('EP-21-S13 freeze tagging when a parcel stops', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true });
  });
  afterAll(async () => {
    await h?.close();
  });
  /** BATCH-2026-044 weighed with TAG-9108 and TAG-9109 tagged; returns the parcel uuid. */
  const tagged = async (s: ParcelShop): Promise<string> => {
    const parcelId = await weighedParcel(h, s);
    await addDraftPieces(h, s, parcelId, [KINDS.haram.code, KINDS.haram.code], 9108);
    return parcelId;
  };
  const update = async (s: ParcelShop, tagNo: string) =>
    h.call('updateTag', { ...TAG_9108, tagNo, version: await pieceVersion(h, s, tagNo), grossG: '84.4000' }, { session: s.staff });
  const allFour = async (s: ParcelShop) => [
    await saveTag(h, s, { tagNo: 'TAG-9120' }),
    await update(s, 'TAG-9108'),
    await h.call(
      'qcTick',
      { parcelId: 'BATCH-2026-044', tagNo: 'TAG-9108', reweighG: '84.5000', scaleAgrees: true, hallmark: true, deductions: true },
      { session: s.staff },
    ),
    await h.call('sendTagBack', { parcelId: 'BATCH-2026-044', tagNo: 'TAG-9108', version: await pieceVersion(h, s, 'TAG-9108') }, { session: s.staff }),
  ];
  const changes = async (s: ParcelShop) =>
    (await h.pool.query<{ n: number }>('select count(*)::int as n from audit_entries where shop_id = $1', [s.shop.shopId])).rows[0].n;
  it('S13 AC3: on a stopped parcel a tag, re-tag, check and send-back are each refused with the stopped sentence; on a released one with the released sentence', async () => {
    const s = await newParcelShop(h);
    await tagged(s);
    // Stopped by a raised problem (EP-24's raiseProblem).
    const raised = await h.call('raiseProblem', { targetKind: 'parcel', targetId: 'BATCH-2026-044', text: 'Two kemp stones are loose.' }, { session: s.staff });
    expect(raised.status, JSON.stringify(raised.body)).toBe(200);
    const before = await changes(s);
    expect(await allFour(s)).toEqual([refused(STOPPED), refused(STOPPED), refused(STOPPED), refused(STOPPED)]);
    await setParcelStatus(h, s, 'BATCH-2026-044', 'released');
    expect(await allFour(s)).toEqual([refused(RELEASED), refused(RELEASED), refused(RELEASED), refused(RELEASED)]);
    expect(await changes(s)).toBe(before);
    const { rows } = await h.pool.query<{ gross_units: number }>(`select gross_units from pieces where shop_id = $1 and tag_no = 'TAG-9108'`, [
      s.shop.shopId,
    ]);
    expect(rows[0].gross_units).toBe(845_000);
  });
  it('S13 AC4: while the owner re-checks TAG-9108, its re-tag is accepted; another piece, a new tag and a check are refused', async () => {
    const s = await newParcelShop(h);
    await tagged(s);
    await setParcelStatus(h, s, 'BATCH-2026-044', 'stopped', 'TAG-9108');
    expect(await update(s, 'TAG-9109')).toMatchObject(refused(STOPPED));
    expect(await saveTag(h, s, { tagNo: 'TAG-9120' })).toMatchObject(refused(STOPPED));
    expect(
      await h.call(
        'qcTick',
        { parcelId: 'BATCH-2026-044', tagNo: 'TAG-9108', reweighG: '84.5000', scaleAgrees: true, hallmark: true, deductions: true },
        { session: s.staff },
      ),
    ).toMatchObject(refused(STOPPED));
    expect(await update(s, 'TAG-9108')).toEqual({ status: 200, body: { ok: true } });
  });
  it('S13 AC5: the re-check save clears resolution and recheck_piece_id, leaves the parcel stopped and is audited as tag_rechecked', async () => {
    const s = await newParcelShop(h);
    const parcelId = await tagged(s);
    await setParcelStatus(h, s, 'BATCH-2026-044', 'stopped', 'TAG-9108');
    expect((await update(s, 'TAG-9108')).status).toBe(200);
    const { rows } = await h.pool.query('select status, resolution, recheck_piece_id from parcels where id = $1', [parcelId]);
    expect(rows[0]).toEqual({ status: 'stopped', resolution: null, recheck_piece_id: null });
    const [entry] = await auditOf(h, s, 'TAG-9108');
    expect(entry).toMatchObject({
      kind: 'tag_rechecked',
      reference: 'BATCH-2026-044',
      before: { grossG: 845_000, resolution: 'rechecking' },
      after: { grossG: 844_000, resolution: null },
    });
    // With the re-check done, the parcel is frozen again for that piece too.
    expect(await update(s, 'TAG-9108')).toMatchObject(refused(STOPPED));
  });
});
