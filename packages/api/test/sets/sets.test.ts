/**
 * Piece sets: createSet, listSets, readSet, addPieceToSet, removePieceFromSet and swapSetPiece through
 * the production app. Selling a set is in sell-set.test.ts.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { insertScoped } from '../../src/db/shop-context.js';
import { addStoredFile, describeDb } from '../db/db-test-helpers.js';
import { outboxOf, refused, seedPiece } from '../stock/stock-test-helpers.js';
import { auditOf, makeSet, type SetsHarness, setRow, setWith, startSetsHarness } from './set-test-helpers.js';

describeDb('Piece sets', () => {
  let h: SetsHarness;
  beforeAll(async () => {
    h = await startSetsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const staff = (op: string, body: unknown) => h.call(op, body, { session: h.session });

  it('createSet makes an open set with the next SET code, one set_created entry and one set.changed event', async () => {
    const first = await staff('createSet', { name: '  Meena bridal  ', setTypeId: 'SET-T-001' });
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ ok: true, id: 'SET-001' });
    const second = await staff('createSet', { name: 'Diwali', setTypeId: 'SET-T-002' });
    expect(second.body).toEqual({ ok: true, id: 'SET-002' });
    expect(await setRow(h, 'SET-001')).toMatchObject({ name: 'Meena bridal', status: 'open', stock_out: null, tags: [] });
    const entries = (await auditOf(h, 'set_created')).filter((e) => e.entity_id === 'SET-001');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ entity_type: 'piece_set', actor_name: 'Rajesh Verma', summary: 'Set SET-001 Meena bridal (Bridal) created' });
    const events = await outboxOf(h, 'set.changed', 'SET-001');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ entity_type: 'piece_set', entity_version: 1, audience: { channels: ['role:staff', 'role:owner'] } });
  });
  it('createSet validation: a blank or long name, a word instead of a code, an unknown or retired type', async () => {
    const before = (await h.pool.query('select 1 from piece_sets where shop_id = $1', [h.shop.shopId])).rowCount;
    expect(await staff('createSet', { name: '   ', setTypeId: 'SET-T-001' })).toMatchObject({
      status: 400,
      body: { code: 'validation', field: 'name', message: 'Give the set a name.' },
    });
    expect((await staff('createSet', { name: 'x'.repeat(121), setTypeId: 'SET-T-001' })).body).toMatchObject({ code: 'validation', field: 'name' });
    expect(await staff('createSet', { name: 'Bridal', setTypeId: 'Bridal' })).toMatchObject({ status: 400, body: { code: 'validation', field: 'setTypeId' } });
    expect(await staff('createSet', { name: 'Bridal', setTypeId: 'SET-T-099' })).toMatchObject({
      status: 400,
      body: { code: 'validation', field: 'setTypeId', message: 'Pick a set type from the list.' },
    });
    expect(await staff('createSet', { name: 'Bridal', setTypeId: 'SET-T-003' })).toMatchObject({
      status: 400,
      body: { code: 'validation', field: 'setTypeId', message: 'Gift is no longer on the set type list.' },
    });
    expect((await h.pool.query('select 1 from piece_sets where shop_id = $1', [h.shop.shopId])).rowCount).toBe(before);
  });
  it('the set operations are for staff and the owner; a karigar is forbidden', async () => {
    const code = await makeSet(h);
    for (const [op, body] of [
      ['createSet', { name: 'Nope', setTypeId: 'SET-T-001' }],
      ['listSets', {}],
      ['readSet', { setId: code }],
      ['addPieceToSet', { setId: code, tagNo: 'TAG-ST-1' }],
      ['removePieceFromSet', { setId: code, tagNo: 'TAG-ST-1' }],
      ['swapSetPiece', { setId: code, removeTagNo: 'TAG-ST-1', addTagNo: 'TAG-ST-2' }],
      ['sellSet', { setId: code, reference: 'R', invoiceNo: 'I' }],
    ] as const) {
      const res = await h.call(op, body, { session: h.karigar.session });
      expect(res.status, op).toBe(403);
      expect(res.body.code, op).toBe('forbidden');
    }
    expect((await h.call('createSet', { name: 'Owner set', setTypeId: 'SET-T-002' }, { session: h.owner })).status).toBe(200);
  });
  it('addPieceToSet puts an in-stock piece in the set, audits it and tells open screens', async () => {
    const code = await setWith(h, ['TAG-ST-A101']);
    await seedPiece(h, 'TAG-ST-A102');
    const res = await staff('addPieceToSet', { setId: code.toLowerCase(), tagNo: 'tag-st-a102' });
    expect(res).toEqual({ status: 200, body: { ok: true } });
    expect((await setRow(h, code))?.tags).toEqual(['TAG-ST-A101', 'TAG-ST-A102']);
    const entries = (await auditOf(h, 'set_piece_added')).filter((e) => e.entity_id === code && e.reference === 'TAG-ST-A102');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      entity_type: 'piece_set',
      before_value: { tags: ['TAG-ST-A101'] },
      after_value: { tags: ['TAG-ST-A101', 'TAG-ST-A102'] },
    });
    const events = (await outboxOf(h, 'set.changed', code)).sort((a, b) => a.entity_version - b.entity_version);
    expect(events.at(-1)).toMatchObject({ entity_type: 'piece_set', payload: { tags: ['TAG-ST-A102'] } });
    expect(events.at(-1)?.entity_version).toBeGreaterThan(events[0].entity_version);
  });
  it('addPieceToSet with a piece already in the set changes nothing and writes no entry', async () => {
    const code = await setWith(h, ['TAG-ST-B101']);
    const before = (await auditOf(h, 'set_piece_added')).length;
    const version = (await setRow(h, code))?.version;
    expect((await staff('addPieceToSet', { setId: code, tagNo: 'TAG-ST-B101' })).status).toBe(200);
    expect((await auditOf(h, 'set_piece_added')).length).toBe(before);
    expect((await setRow(h, code))?.version).toBe(version);
  });
  it('addPieceToSet refuses a piece that is not in stock, a piece in another set and an unknown tag', async () => {
    const code = await setWith(h, ['TAG-ST-C101']);
    const other = await setWith(h, ['TAG-ST-C201']);
    await seedPiece(h, 'TAG-ST-C301', { status: 'draft' });
    expect(await staff('addPieceToSet', { setId: code, tagNo: 'TAG-ST-C301' })).toEqual(refused('TAG-ST-C301 is not in stock, so it cannot go into a set.'));
    expect(await staff('addPieceToSet', { setId: code, tagNo: 'TAG-ST-C201' })).toEqual(refused(`TAG-ST-C201 is already in ${other}. Take it out there first.`));
    expect(await staff('addPieceToSet', { setId: code, tagNo: 'TAG-ST-NOPE' })).toMatchObject({ status: 404, body: { code: 'not_found' } });
    expect(await staff('addPieceToSet', { setId: 'SET-999', tagNo: 'TAG-ST-C101' })).toMatchObject({ status: 404, body: { code: 'not_found' } });
    expect((await setRow(h, code))?.tags).toEqual(['TAG-ST-C101']);
  });
  it('a piece can be in only one set: two sets adding the same piece at once, one wins and the other is told which set has it', async () => {
    const a = await makeSet(h, 'Race A');
    const b = await makeSet(h, 'Race B');
    await seedPiece(h, 'TAG-ST-R101');
    const [one, two] = await Promise.all([
      staff('addPieceToSet', { setId: a, tagNo: 'TAG-ST-R101' }),
      staff('addPieceToSet', { setId: b, tagNo: 'TAG-ST-R101' }),
    ]);
    expect([one.status, two.status].sort()).toEqual([200, 422]);
    const loser = one.status === 422 ? one : two;
    expect(String(loser.body.message)).toMatch(/^TAG-ST-R101 is already in SET-\d+\. Take it out there first\.$/);
    const held = (await h.pool.query('select set_id from piece_set_pieces psp join pieces p on p.id = psp.piece_id where p.tag_no = $1', ['TAG-ST-R101'])).rows;
    expect(held).toHaveLength(1);
  });
  it('removePieceFromSet takes a piece out, even one that is no longer in stock, and refuses one that is not in the set', async () => {
    const code = await setWith(h, ['TAG-ST-D101', 'TAG-ST-D102', 'TAG-ST-D103']);
    await h.pool.query(`update pieces set status = 'scrapped' where shop_id = $1 and tag_no = 'TAG-ST-D102'`, [h.shop.shopId]);
    expect(await staff('removePieceFromSet', { setId: code, tagNo: 'TAG-ST-D102' })).toEqual({ status: 200, body: { ok: true } });
    expect((await setRow(h, code))?.tags).toEqual(['TAG-ST-D101', 'TAG-ST-D103']);
    const entries = (await auditOf(h, 'set_piece_removed')).filter((e) => e.entity_id === code);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ reference: 'TAG-ST-D102', before_value: { tags: ['TAG-ST-D101', 'TAG-ST-D102', 'TAG-ST-D103'] }, after_value: { tags: ['TAG-ST-D101', 'TAG-ST-D103'] } });
    expect(await staff('removePieceFromSet', { setId: code, tagNo: 'TAG-ST-D102' })).toEqual(refused(`TAG-ST-D102 is not in ${code}.`));
    // The removed piece is free for another set.
    const other = await makeSet(h);
    await seedPiece(h, 'TAG-ST-D104');
    expect((await staff('removePieceFromSet', { setId: code, tagNo: 'TAG-ST-NOPE' })).status).toBe(404);
    expect((await staff('addPieceToSet', { setId: other, tagNo: 'TAG-ST-D101' })).status).toBe(422);
    await staff('removePieceFromSet', { setId: code, tagNo: 'TAG-ST-D101' });
    expect((await staff('addPieceToSet', { setId: other, tagNo: 'TAG-ST-D101' })).status).toBe(200);
  });
  it('swapSetPiece replaces a piece in its place, in one entry', async () => {
    const code = await setWith(h, ['TAG-ST-E101', 'TAG-ST-E102', 'TAG-ST-E103']);
    await seedPiece(h, 'TAG-ST-E201');
    expect(await staff('swapSetPiece', { setId: code, removeTagNo: 'TAG-ST-E102', addTagNo: 'TAG-ST-E201' })).toEqual({ status: 200, body: { ok: true } });
    expect((await setRow(h, code))?.tags).toEqual(['TAG-ST-E101', 'TAG-ST-E201', 'TAG-ST-E103']);
    const entries = (await auditOf(h, 'set_piece_swapped')).filter((e) => e.entity_id === code);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ reference: 'TAG-ST-E201', after_value: { tags: ['TAG-ST-E101', 'TAG-ST-E201', 'TAG-ST-E103'] } });
    // The piece swapped out is free again.
    const other = await makeSet(h);
    expect((await staff('addPieceToSet', { setId: other, tagNo: 'TAG-ST-E102' })).status).toBe(200);
  });
  it('swapSetPiece refuses a bad swap and leaves the set as it was', async () => {
    const code = await setWith(h, ['TAG-ST-F101', 'TAG-ST-F102']);
    const other = await setWith(h, ['TAG-ST-F301']);
    await seedPiece(h, 'TAG-ST-F201', { status: 'draft' });
    await seedPiece(h, 'TAG-ST-F202');
    const unchanged = async () => expect((await setRow(h, code))?.tags).toEqual(['TAG-ST-F101', 'TAG-ST-F102']);
    expect(await staff('swapSetPiece', { setId: code, removeTagNo: 'TAG-ST-F101', addTagNo: 'TAG-ST-F201' })).toEqual(refused('TAG-ST-F201 is not in stock, so it cannot go into a set.'));
    expect(await staff('swapSetPiece', { setId: code, removeTagNo: 'TAG-ST-F101', addTagNo: 'TAG-ST-F301' })).toEqual(refused(`TAG-ST-F301 is already in ${other}. Take it out there first.`));
    expect(await staff('swapSetPiece', { setId: code, removeTagNo: 'TAG-ST-F202', addTagNo: 'TAG-ST-F101' })).toEqual(refused(`TAG-ST-F202 is not in ${code}.`));
    expect(await staff('swapSetPiece', { setId: code, removeTagNo: 'TAG-ST-F101', addTagNo: 'TAG-ST-F102' })).toEqual(refused(`TAG-ST-F102 is already in ${code}.`));
    expect(await staff('swapSetPiece', { setId: code, removeTagNo: 'TAG-ST-F101', addTagNo: 'tag-st-f101' })).toEqual(refused('Pick a different piece to swap in.'));
    expect((await staff('swapSetPiece', { setId: code, removeTagNo: 'TAG-ST-F101', addTagNo: 'TAG-ST-NOPE' })).status).toBe(404);
    await unchanged();
  });
  it('readSet gives the set with each piece and its status now, and a piece that left stock stays in the set', async () => {
    const code = await setWith(h, ['TAG-ST-G101', 'TAG-ST-G102']);
    await h.pool.query(`update pieces set status = 'stopped', prev_status = 'in_stock' where shop_id = $1 and tag_no = 'TAG-ST-G102'`, [h.shop.shopId]);
    const res = await staff('readSet', { setId: code });
    expect(res.status).toBe(200);
    expect(res.body.set).toMatchObject({
      id: code,
      status: 'open',
      setType: { id: 'SET-T-001', name: 'Bridal' },
      pieceCount: 2,
      unavailableCount: 1,
      stockOutId: null,
      members: [
        { tagNo: 'TAG-ST-G101', status: 'in_stock' },
        { tagNo: 'TAG-ST-G102', status: 'stopped' },
      ],
    });
    expect(JSON.stringify(res.body)).not.toMatch(/amount|price|value/i);
    expect(await staff('readSet', { setId: 'SET-404' })).toMatchObject({ status: 404, body: { code: 'not_found' } });
    expect(await staff('readSet', {})).toMatchObject({ status: 400, body: { code: 'validation', field: 'setId' } });
  });
  it('listSets pages through every set once and filters by status', async () => {
    const all = await staff('listSets', {});
    expect(all.status).toBe(200);
    const total = (await h.pool.query('select 1 from piece_sets where shop_id = $1', [h.shop.shopId])).rowCount;
    expect((all.body.items as unknown[]).length).toBe(total);
    const open = await staff('listSets', { status: 'open' });
    expect((open.body.items as Array<{ status: string }>).every((i) => i.status === 'open')).toBe(true);
    expect(((await staff('listSets', { status: 'sold' })).body.items as unknown[]).length).toBe(0);
    const first = await staff('listSets', { pageSize: 2 });
    expect(first.body.items).toHaveLength(2);
    expect(first.body.nextCursor).toEqual(expect.any(String));
    const seen = (first.body.items as Array<{ id: string }>).map((i) => i.id);
    for (let cursor = first.body.nextCursor as string | null; cursor !== null; ) {
      const page = await staff('listSets', { pageSize: 2, cursor });
      expect(page.status).toBe(200);
      seen.push(...(page.body.items as Array<{ id: string }>).map((i) => i.id));
      cursor = page.body.nextCursor as string | null;
    }
    expect(seen).toHaveLength(total ?? -1);
    expect(new Set(seen).size).toBe(seen.length);
    expect(await staff('listSets', { status: 'bogus' })).toMatchObject({ status: 400, body: { code: 'validation' } });
    expect(await staff('listSets', { cursor: 'not-a-cursor' })).toMatchObject({ status: 400, body: { code: 'validation' } });
  });
  it('readPiece names the set a piece is in, and null for a piece in none', async () => {
    const code = await setWith(h, ['TAG-ST-H101'], 'Drawer set');
    await seedPiece(h, 'TAG-ST-H102');
    expect((await staff('readPiece', { tagNo: 'TAG-ST-H101' })).body.piece).toMatchObject({ set: { id: code, name: 'Drawer set', status: 'open' } });
    expect((await staff('readPiece', { tagNo: 'TAG-ST-H102' })).body.piece).toMatchObject({ set: null });
  });
  it('a set shows its pieces with purity, pure gold and first photo, and the first photo found is its cover', async () => {
    const code = await setWith(h, ['TAG-ST-Q101', 'TAG-ST-Q102', 'TAG-ST-Q103']);
    const photo = async (tag: string, fileCode: string, position: number) => {
      const piece = (await h.pool.query<{ id: string }>('select id from pieces where shop_id = $1 and tag_no = $2', [h.shop.shopId, tag])).rows[0].id;
      await insertScoped(h.pool, h.shop, 'attachments', {
        code: `ATT-${fileCode}`,
        file_id: await addStoredFile(h.pool, h.shop, fileCode),
        owner_type: 'piece',
        piece_id: piece,
        role: 'photo',
        position,
        attached_by_name: 'Rajesh Verma',
        attached_at: new Date('2026-11-08T05:00:00Z'),
      });
    };
    expect(((await staff('readSet', { setId: code })).body.set as { coverFileId: unknown }).coverFileId).toBeNull();
    await photo('TAG-ST-Q102', 'FILE-2026-Q0002', 2);
    await photo('TAG-ST-Q102', 'FILE-2026-Q0001', 1);
    await photo('TAG-ST-Q103', 'FILE-2026-Q0003', 1);
    const set = (await staff('readSet', { setId: code })).body.set as { coverFileId: string; members: Array<Record<string, unknown>> };
    expect(set.coverFileId).toBe('FILE-2026-Q0001');
    expect(set.members.map((m) => [m.tagNo, m.photoFileId])).toEqual([
      ['TAG-ST-Q101', null],
      ['TAG-ST-Q102', 'FILE-2026-Q0001'],
      ['TAG-ST-Q103', 'FILE-2026-Q0003'],
    ]);
    expect(set.members[0]).toMatchObject({ purity: null, pureGoldG: '41.5900' });
    const listed = ((await staff('listSets', {})).body.items as Array<{ id: string; coverFileId: string | null }>).find((i) => i.id === code);
    expect(listed?.coverFileId).toBe('FILE-2026-Q0001');
  });
  it('listPieces names the set a piece is in, so a picker can show it and skip it', async () => {
    const code = await setWith(h, ['TAG-ST-P101'], 'Picker set');
    await seedPiece(h, 'TAG-ST-P102');
    const card = async (q: string) => ((await staff('listPieces', { filter: 'can_sell', q })).body.items as Array<{ set: unknown }>)[0];
    expect((await card('TAG-ST-P101')).set).toEqual({ id: code, name: 'Picker set' });
    expect((await card('TAG-ST-P102')).set).toBeNull();
  });
  it('listPieces can match a tag anywhere in it, for a picker that suggests as the person types', async () => {
    await seedPiece(h, 'TAG-ST-ZZ8841');
    const tags = async (extra: Record<string, unknown>) =>
      ((await staff('listPieces', { filter: 'can_sell', ...extra })).body.items as Array<{ tagNo: string }>).map((c) => c.tagNo);
    expect(await tags({ q: 'TAG-ST-ZZ88' })).toEqual([]);
    expect(await tags({ q: 'TAG-ST-ZZ88', anywhere: true })).toEqual(['TAG-ST-ZZ8841']);
    expect(await tags({ q: 'st-zz', anywhere: true })).toEqual(['TAG-ST-ZZ8841']);
    expect(await tags({ q: '8841' })).toEqual(['TAG-ST-ZZ8841']);
    expect(await tags({ q: '%', anywhere: true })).toEqual([]);
  });
  it('the owner keeps the set types: listReference gives them in order, and staff cannot change them', async () => {
    const list = await h.asOwner('listReference', { list: 'setTypes' });
    expect((list.body.entries as Array<{ id: string; name: string }>).map((e) => `${e.id} ${e.name}`)).toEqual(['SET-T-001 Bridal', 'SET-T-002 Festival']);
    const added = await h.asOwner('createReferenceEntry', { list: 'setTypes', name: 'Anniversary' });
    expect(added).toEqual({ status: 200, body: { ok: true, id: 'SET-T-004' } });
    expect((await staff('createReferenceEntry', { list: 'setTypes', name: 'Staff try' })).status).toBe(403);
    expect((await staff('listReference', { list: 'setTypes' })).status).toBe(200);
    expect((await h.call('listReference', { list: 'setTypes' }, { session: h.karigar.session })).body.entries).toEqual([]);
  });
});
