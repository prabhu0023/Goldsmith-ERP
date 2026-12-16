/**
 * The pictures of a set itself: attached through the file operations (owner type piece_set, role
 * photo), shown by readSet, first one is the cover on listSets, each change tells open screens and is
 * audited, and a sold set takes none and loses none.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addStoredFile, describeDb } from '../db/db-test-helpers.js';
import { outboxOf } from '../stock/stock-test-helpers.js';
import { auditOf, makeSet, type SetsHarness, setWith, startSetsHarness } from './set-test-helpers.js';
import { insertScoped } from '../../src/db/shop-context.js';
import { SALE } from '../stock/stock-out-test-helpers.js';

describeDb('Set pictures', () => {
  let h: SetsHarness;
  let n = 0;
  beforeAll(async () => {
    h = await startSetsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const staff = (op: string, body: unknown) => h.call(op, body, { session: h.session });
  const file = async () => {
    const code = `FILE-2026-S${String(++n).padStart(4, '0')}`;
    const id = await addStoredFile(h.pool, h.shop, code);
    await h.pool.query('update stored_files set uploaded_by = $2 where id = $1', [id, h.userId]);
    return code;
  };
  const attach = async (setId: string, fileId?: string) =>
    staff('createAttachment', { fileId: fileId ?? (await file()), ownerType: 'piece_set', ownerId: setId, role: 'photo' });
  const read = async (setId: string) =>
    (await staff('readSet', { setId })).body.set as { coverFileId: string | null; images: Array<{ attachmentId: string; fileId: string }> };

  it('a picture is attached to a set, kept in order, and the first one is the set\'s cover', async () => {
    const code = await makeSet(h);
    expect((await read(code)).images).toEqual([]);
    const a = await file();
    const b = await file();
    expect((await attach(code, a)).status).toBe(200);
    expect((await attach(code, b)).status).toBe(200);
    const set = await read(code);
    expect(set.images.map((i) => i.fileId)).toEqual([a, b]);
    expect(set.coverFileId).toBe(a);
    const listed = ((await staff('listSets', {})).body.items as Array<{ id: string; coverFileId: string | null }>).find((i) => i.id === code);
    expect(listed?.coverFileId).toBe(a);
    const list = await staff('listAttachments', { ownerType: 'piece_set', ownerId: code });
    expect((list.body.items as unknown[]).length).toBe(2);
  });
  it('the set\'s own picture is the cover even when a piece has a photo; with none, the first piece photo is', async () => {
    const code = await setWith(h, ['TAG-ST-I101']);
    const piece = (await h.pool.query<{ id: string }>('select id from pieces where shop_id = $1 and tag_no = $2', [h.shop.shopId, 'TAG-ST-I101'])).rows[0].id;
    const pieceFile = await file();
    await insertScoped(h.pool, h.shop, 'attachments', {
      code: `ATT-${pieceFile}`,
      file_id: (await h.pool.query<{ id: string }>('select id from stored_files where shop_id = $1 and code = $2', [h.shop.shopId, pieceFile])).rows[0].id,
      owner_type: 'piece',
      piece_id: piece,
      role: 'photo',
      position: 1,
      attached_by_name: 'Rajesh Verma',
      attached_at: new Date('2026-11-08T05:00:00Z'),
    });
    expect((await read(code)).coverFileId).toBe(pieceFile);
    const own = await file();
    await attach(code, own);
    expect((await read(code)).coverFileId).toBe(own);
    const set = await read(code);
    expect((await staff('deleteAttachment', { attachmentId: set.images[0].attachmentId })).status).toBe(200);
    expect(await read(code)).toMatchObject({ images: [], coverFileId: pieceFile });
  });
  it('attaching and detaching are audited against the set and tell open screens', async () => {
    const code = await makeSet(h);
    const f = await file();
    await attach(code, f);
    const set = await read(code);
    await staff('deleteAttachment', { attachmentId: set.images[0].attachmentId });
    const kinds = (await auditOf(h, 'file_attached', 'file_detached')).filter((e) => e.entity_id === code);
    expect(kinds.map((e) => e.kind).sort()).toEqual(['file_attached', 'file_detached']);
    expect(kinds.every((e) => e.entity_type === 'piece_set')).toBe(true);
    const events = (await outboxOf(h, 'set.changed', code)).sort((x, y) => x.entity_version - y.entity_version);
    expect(events.map((e) => e.entity_version)).toEqual([1, 2, 3]);
  });
  it('refuses a role a set does not take, the same file twice, and an unknown set', async () => {
    const code = await makeSet(h);
    const f = await file();
    expect(await staff('createAttachment', { fileId: f, ownerType: 'piece_set', ownerId: code, role: 'reference' })).toMatchObject({ status: 400, body: { code: 'validation', field: 'role' } });
    expect((await attach(code, f)).status).toBe(200);
    expect(await attach(code, f)).toMatchObject({ status: 409, body: { code: 'conflict' } });
    expect(await attach('SET-9999')).toMatchObject({ status: 404, body: { code: 'not_found' } });
    expect((await h.call('createAttachment', { fileId: await file(), ownerType: 'piece_set', ownerId: code, role: 'photo' }, { session: h.karigar.session })).status).toBe(403);
  });
  it('a sold set takes no picture and loses none', async () => {
    const code = await setWith(h, ['TAG-ST-I201']);
    await attach(code);
    expect((await staff('sellSet', { setId: code, ...SALE })).status).toBe(200);
    const refused = { status: 422, body: { code: 'rule_refused', message: `${code} is sold, so it cannot be changed.` } };
    expect(await attach(code)).toEqual(refused);
    const set = await read(code);
    expect(await staff('deleteAttachment', { attachmentId: set.images[0].attachmentId })).toEqual(refused);
    expect((await read(code)).images).toHaveLength(1);
  });
});
