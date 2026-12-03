/**
 * EP-21-S5: the tagging rules on the server. Each refusal stores nothing. The parcel row is locked
 * for the save, so two saves at once are checked one after the other: the count race and the
 * duplicate-tag race each give exactly one success and one clear refusal, never a 500. These two
 * races are the ones the verification loop runs 10 times.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addEntry } from '../reference/reference-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { expectExactlyOne, raceRuns, releaseTogether } from '../support/concurrency.js';
import {
  addDraftPiece,
  addDraftPieces,
  addHandedParcel,
  addStaff,
  KINDS,
  type ParcelShop,
  newParcelShop,
  refused,
  saveTag,
  weighedParcel,
} from './parcel-test-helpers.js';
describeDb('EP-21-S5 the tagging rules on the server', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });
  const pieces = async (s: ParcelShop) =>
    (await h.pool.query<{ n: number }>('select count(*)::int as n from pieces where shop_id = $1', [s.shop.shopId])).rows[0].n;
  const tagSaves = async (s: ParcelShop) =>
    (await h.pool.query<{ n: number }>(`select count(*)::int as n from audit_entries where shop_id = $1 and kind = 'tag_saved'`, [s.shop.shopId]))
      .rows[0].n;
  it('S5 AC1: a tag on BATCH-2026-045, which has no weighings, is refused with "Weigh the parcel before tagging."', async () => {
    const s = await newParcelShop(h);
    await addHandedParcel(h, s, 'BATCH-2026-045');
    expect(await saveTag(h, s, { parcelId: 'BATCH-2026-045' })).toMatchObject(refused('Weigh the parcel before tagging.'));
    expect(await pieces(s)).toBe(0);
  });
  it('S5 AC2: TAG-8841 on a piece of BATCH-2026-041 makes a TAG-8841 on BATCH-2026-044 refused (epic AC2)', async () => {
    const s = await newParcelShop(h);
    const other = await weighedParcel(h, s, 'BATCH-2026-041');
    await addDraftPiece(h, s, other, 'TAG-8841');
    await weighedParcel(h, s);
    const res = await saveTag(h, s, { tagNo: 'tag-8841' });
    expect(res).toEqual({ status: 400, body: { code: 'validation', field: 'tagNo', message: 'TAG-8841 is already used on another piece.' } });
    expect(await pieces(s)).toBe(1);
    expect(await tagSaves(s)).toBe(0);
  });
  it('S5 AC3: a fifth Polki Kada · pair is refused with the count sentence, and a kind not on the list with its sentence (epic AC4)', async () => {
    const s = await newParcelShop(h);
    const parcelId = await weighedParcel(h, s);
    await addDraftPieces(h, s, parcelId, [KINDS.kada.code, KINDS.kada.code, KINDS.kada.code, KINDS.kada.code]);
    expect(await saveTag(h, s, { kindId: KINDS.kada.code, name: 'Polki Kada' })).toMatchObject(
      refused('All 4 Polki Kada · pair on the list are already tagged.'),
    );
    await addEntry(h.pool, s.shop, 'categories', { code: 'CAT-005', name: 'Gold Bangle' });
    expect(await saveTag(h, s, { kindId: 'CAT-005', name: 'Bangle' })).toMatchObject(refused("Gold Bangle is not on this parcel's list."));
    expect(await pieces(s)).toBe(4);
    // The other kinds still have room.
    expect((await saveTag(h, s)).status).toBe(200);
  });
  it('S5 AC4: with 3 of 4 Kundan Choker tagged, two saves at once give one success and one count refusal', async () => {
    const s = await newParcelShop(h);
    const manifest = [
      { kindId: KINDS.choker.code, count: 4 },
      { kindId: KINDS.haram.code, count: 4 },
    ];
    const parcelId = await weighedParcel(h, s, 'BATCH-2026-044', { manifest });
    await addDraftPieces(h, s, parcelId, [KINDS.choker.code, KINDS.choker.code, KINDS.choker.code]);
    const choker = { kindId: KINDS.choker.code, name: 'Kundan Choker' };
    const results = await releaseTogether([
      () => saveTag(h, s, { ...choker, tagNo: 'TAG-9201' }),
      () => saveTag(h, s, { ...choker, tagNo: 'TAG-9202' }, s.owner),
    ]);
    const { losers } = expectExactlyOne(results);
    expect(losers).toEqual([refused('All 4 Kundan Choker on the list are already tagged.')]);
    const { rows } = await h.pool.query<{ n: number }>(
      `select count(*)::int as n from pieces p join categories c on c.id = p.category_id where p.parcel_id = $1 and c.code = $2`,
      [parcelId, KINDS.choker.code],
    );
    expect(rows[0].n).toBe(4);
    expect(await tagSaves(s)).toBe(1);
  });
  it('S5 concurrency: same tag number, saved twice at once on one parcel or on two, gives one success and the tag sentence', async () => {
    const s = await newParcelShop(h);
    await weighedParcel(h, s);
    await weighedParcel(h, s, 'BATCH-2026-046');
    const used = { status: 400, body: { code: 'validation', field: 'tagNo', message: 'TAG-9300 is already used on another piece.' } };
    const sameParcel = await releaseTogether([
      () => saveTag(h, s, { tagNo: 'TAG-9300' }),
      () => saveTag(h, s, { tagNo: 'TAG-9300' }, s.owner),
    ]);
    expect(expectExactlyOne(sameParcel).losers).toEqual([used]);
    const twoParcels = await releaseTogether([
      () => saveTag(h, s, { tagNo: 'TAG-9301' }),
      () => saveTag(h, s, { tagNo: 'TAG-9301', parcelId: 'BATCH-2026-046' }, s.owner),
    ]);
    expect(expectExactlyOne(twoParcels).losers).toEqual([{ ...used, body: { ...used.body, message: 'TAG-9301 is already used on another piece.' } }]);
    expect(await pieces(s)).toBe(2);
    expect(await tagSaves(s)).toBe(2);
  });
  it('EP-40-S8 AC2: Rajesh and Deepak save two different tags on one parcel at once; both answer 200, the count rises by 2, two tag_saved entries', async () => {
    for (let run = 0; run < raceRuns(); run++) {
      const s = await newParcelShop(h);
      await weighedParcel(h, s);
      const deepak = await addStaff(h, s);
      const first = (await h.call('reserveTagNumber', {}, { session: s.staff })).body.tagNo as string;
      const second = (await h.call('reserveTagNumber', {}, { session: deepak.session })).body.tagNo as string;
      expect(first).toMatch(/^TAG-\d{4}-\d{4}$/);
      expect(second).toMatch(/^TAG-\d{4}-\d{4}$/);
      expect(second).not.toBe(first);
      const answers = await releaseTogether([() => saveTag(h, s, { tagNo: first }), () => saveTag(h, s, { tagNo: second }, deepak.session)]);
      expect(answers.map((a) => a.status)).toEqual([200, 200]);
      expect(await pieces(s)).toBe(2);
      expect(await tagSaves(s)).toBe(2);
    }
  });
  it('S5 AC5: stones above gross, gross 0, no name, no tag number or no scale each answer their sentence', async () => {
    const s = await newParcelShop(h);
    await weighedParcel(h, s);
    const cases: Array<[Record<string, unknown>, unknown]> = [
      [{ grossG: '8.0000', stoneG: '9.0000' }, refused('Stones cannot weigh more than the piece.')],
      [{ grossG: '0', stoneG: '0' }, refused('Enter what the piece weighs on the scale.')],
      [{ name: '  ' }, refused('Name the piece.')],
      [{ tagNo: '' }, refused('Give the piece a tag number.')],
      [{ scaleId: '' }, refused('Pick the scale this piece was weighed on.')],
      [{ scaleId: 'SC-NONE' }, { status: 400, body: { code: 'validation', field: 'scaleId', message: 'Pick the scale this piece was weighed on.' } }],
      [{ kindId: 'CAT-999' }, { status: 400, body: { code: 'validation', field: 'kindId' } }],
    ];
    for (const [body, expected] of cases) expect(await saveTag(h, s, body), JSON.stringify(body)).toMatchObject(expected as object);
    expect(await pieces(s)).toBe(0);
    expect(await tagSaves(s)).toBe(0);
  });
  it('S5 rule: a HUID already on another piece is refused naming that piece, and a karigar may not tag', async () => {
    const s = await newParcelShop(h);
    const parcelId = await weighedParcel(h, s);
    await addDraftPiece(h, s, parcelId, 'TAG-9101', { huid: '4T71M9' });
    expect(await saveTag(h, s, { huid: '4t71m9' })).toEqual({
      status: 400,
      body: { code: 'validation', field: 'huid', message: '4T71M9 is already on TAG-9101.' },
    });
    expect(await saveTag(h, s, {}, s.karigar)).toMatchObject({ status: 403, body: { code: 'forbidden' } });
    expect(await saveTag(h, s, { parcelId: 'BATCH-2026-404' })).toMatchObject({ status: 404, body: { code: 'not_found' } });
    expect(await pieces(s)).toBe(1);
  });
});
