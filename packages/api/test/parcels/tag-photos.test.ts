/**
 * EP-21-S7: photos on a tag. Pictures are uploaded through POST /api/files (EP-09-S2, in-memory
 * storage in the production harness) and attached to the piece in the order given by the tag
 * save. A photo must be an image the caller uploaded that is on no record yet. The checker reads
 * the first one through a signed, expiring link (EP-09-S5).
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { jpeg, pdf } from '../files/test-images.js';
import { type Harness, SERVER_NOW, sessionCookie, startHarness } from '../support/api-harness.js';
import { expectExactlyOne, releaseTogether } from '../support/concurrency.js';
import { addStaff, auditOf, newParcelShop, pieceVersion, saveTag, TAG_9108, weighedParcel } from './parcel-test-helpers.js';
const MB = 1024 * 1024;
describeDb('EP-21-S7 photos on a tag', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });
  const upload = async (session: string, bytes: Buffer, name: string) => {
    const res = await fetch(`${h.base}/api/files?${new URLSearchParams({ name })}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', cookie: sessionCookie(session) },
      body: bytes,
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const photo = async (session: string, name: string): Promise<string> => {
    const res = await upload(session, await jpeg(), name);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body.id as string;
  };
  const photosOf = async (session: string, tagNo: string) => {
    const res = await h.call('readParcel', { parcelId: 'BATCH-2026-044' }, { session });
    return (res.body.parcel as { pieces: Array<{ tagNo: string; photoFileIds: string[] }> }).pieces.find((p) => p.tagNo === tagNo)?.photoFileIds;
  };
  const notYours = { status: 400, body: { code: 'validation', field: 'photoFileIds', message: 'Pick a photo you uploaded that is not on another record.' } };
  it('S7 AC1: three photos added by Rajesh are uploaded, and the saved piece lists the three ids in the order added', async () => {
    const s = await newParcelShop(h);
    await weighedParcel(h, s);
    const ids = [await photo(s.staff, 'front.jpg'), await photo(s.staff, 'side.jpg'), await photo(s.staff, 'clasp.jpg')];
    expect(await saveTag(h, s, { photoFileIds: [ids[2], ids[0], ids[1]] })).toEqual({ status: 200, body: { ok: true, id: 'TAG-9108' } });
    expect(await photosOf(s.staff, 'TAG-9108')).toEqual([ids[2], ids[0], ids[1]]);
    const saved = (await auditOf(h, s, 'TAG-9108')).find((e) => e.kind === 'tag_saved');
    expect(saved?.after).toMatchObject({ photoFileIds: [ids[2], ids[0], ids[1]] });
  });
  it('S7 rule: a photo another user uploaded, or one already on a piece, is refused and nothing is stored', async () => {
    const s = await newParcelShop(h);
    await weighedParcel(h, s);
    const sanjays = await photo(s.owner, 'owner.jpg');
    expect(await saveTag(h, s, { photoFileIds: [sanjays] })).toEqual(notYours);
    const mine = await photo(s.staff, 'mine.jpg');
    expect((await saveTag(h, s, { photoFileIds: [mine] })).status).toBe(200);
    expect(await saveTag(h, s, { tagNo: 'TAG-9109', photoFileIds: [mine] })).toEqual(notYours);
    expect(await saveTag(h, s, { tagNo: 'TAG-9109', photoFileIds: ['FILE-2026-99999'] })).toEqual(notYours);
    const { rows } = await h.pool.query('select tag_no from pieces where shop_id = $1', [s.shop.shopId]);
    expect(rows).toEqual([{ tag_no: 'TAG-9108' }]);
  });
  it('S7 concurrency: one photo saved on two parcels at once is attached to one piece; the other save gets the photo sentence', async () => {
    const s = await newParcelShop(h);
    await weighedParcel(h, s);
    await weighedParcel(h, s, 'BATCH-2026-046');
    const mine = await photo(s.staff, 'twice.jpg');
    const results = await releaseTogether([
      () => saveTag(h, s, { photoFileIds: [mine] }),
      () => saveTag(h, s, { tagNo: 'TAG-9109', parcelId: 'BATCH-2026-046', photoFileIds: [mine] }),
    ]);
    expect(expectExactlyOne(results).losers).toEqual([notYours]);
    const { rows } = await h.pool.query<{ n: number }>(
      `select count(*)::int as n from attachments a join stored_files f on f.id = a.file_id where a.shop_id = $1 and f.code = $2`,
      [s.shop.shopId, mine],
    );
    expect(rows[0].n).toBe(1);
  });
  it('S7 AC2: a 25 MB file or a PDF is refused with the EP-09-S3 sentence, and the tag still saves with its typed values', async () => {
    const s = await newParcelShop(h);
    await weighedParcel(h, s);
    expect(await upload(s.staff, Buffer.alloc(25 * MB, 0xff), 'huge.jpg')).toEqual({
      status: 413,
      body: { code: 'validation', field: 'file', message: 'The file is larger than 10 MB, the largest allowed.' },
    });
    expect(await upload(s.staff, pdf(), 'piece.pdf')).toEqual({
      status: 415,
      body: { code: 'validation', field: 'file', message: 'Only JPEG, PNG and WebP images can be uploaded.' },
    });
    expect(await saveTag(h, s, { huid: '4T71M9' })).toEqual({ status: 200, body: { ok: true, id: 'TAG-9108' } });
  });
  it('S7 AC3: Deepak checking TAG-9108 gets the first photo through a signed, expiring link; a karigar does not', async () => {
    const s = await newParcelShop(h);
    await weighedParcel(h, s);
    const first = await photo(s.staff, 'first.jpg');
    await saveTag(h, s, { photoFileIds: [first, await photo(s.staff, 'second.jpg')] });
    const deepak = await addStaff(h, s);
    const [thumb] = (await photosOf(deepak.session, 'TAG-9108')) ?? [];
    expect(thumb).toBe(first);
    const res = await h.call('readFileLinks', { files: [{ fileId: thumb, size: 'thumbnail' }] }, { session: deepak.session });
    expect(res.status).toBe(200);
    const [link] = res.body.links as Array<{ url: string; expiresAt: string }>;
    expect(link.url).toMatch(new RegExp(`^/api/files/${first}/thumbnail\\?exp=\\d+&sig=[A-Za-z0-9_-]{43}$`));
    expect(Date.parse(link.expiresAt)).toBeGreaterThan(SERVER_NOW.getTime());
    const karigar = await h.call('readFileLinks', { files: [{ fileId: thumb, size: 'thumbnail' }] }, { session: s.karigar });
    expect(karigar.status).toBe(404);
  });
  it('S7 AC4: a tag saved with no photo is accepted and lists no photo', async () => {
    const s = await newParcelShop(h);
    await weighedParcel(h, s);
    expect((await h.call('saveTag', TAG_9108, { session: s.staff })).status).toBe(200);
    expect(await photosOf(s.staff, 'TAG-9108')).toEqual([]);
  });
  it('S7 rule: a re-tag keeps the photos still listed, attaches new ones after them and detaches the rest', async () => {
    const s = await newParcelShop(h);
    await weighedParcel(h, s);
    const [a, b, c] = [await photo(s.staff, 'a.jpg'), await photo(s.staff, 'b.jpg'), await photo(s.staff, 'c.jpg')];
    await saveTag(h, s, { photoFileIds: [a, b] });
    const res = await h.call('updateTag', { ...TAG_9108, version: await pieceVersion(h, s, 'TAG-9108'), photoFileIds: [b, c] }, { session: s.staff });
    expect(res).toEqual({ status: 200, body: { ok: true } });
    expect(await photosOf(s.staff, 'TAG-9108')).toEqual([b, c]);
    const kinds = (await h.pool.query<{ kind: string }>(
      `select kind from audit_entries where shop_id = $1 and kind in ('file_attached', 'file_detached') order by kind`,
      [s.shop.shopId],
    )).rows.map((r) => r.kind);
    expect(kinds).toEqual(['file_attached', 'file_attached', 'file_attached', 'file_detached']);
    // No list leaves the photos as they are.
    await h.call('updateTag', { ...TAG_9108, version: await pieceVersion(h, s, 'TAG-9108') }, { session: s.staff });
    expect(await photosOf(s.staff, 'TAG-9108')).toEqual([b, c]);
  });
});
