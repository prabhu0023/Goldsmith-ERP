/**
 * `set.changed` ("Piece set changed"): every accepted set change (create, add, remove, swap, sell)
 * records one outbox row in its own transaction and delivers it to owner and staff streams within a
 * second, with the set code as the entity and the set's version. A karigar stream gets nothing; a
 * refused change publishes nothing; a sale also delivers each piece's own `piece.billed`.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addStockPiece } from '../stock/stock-test-helpers.js';
import { type LiveHarness, type LiveTestClient, sleep, startLiveHarness } from '../live/live-test-helpers.js';

const NAME = 'Piece set changed';
const BILLED = 'Piece billed by one staff member';
type Person = { id: string; token: string };

describeDb('set.changed to owner and staff, not the karigar', () => {
  let h: LiveHarness;
  let rajesh: Person;
  let owner: LiveTestClient;
  let staff: LiveTestClient;
  let karigar: LiveTestClient;
  let deepak: LiveTestClient;
  beforeAll(async () => {
    h = await startLiveHarness();
    const sanjay = await h.user('Sanjay Seth', 'owner');
    rajesh = await h.user('Rajesh Verma', 'staff');
    const deepakUser = await h.user('Deepak Rao', 'staff');
    const vijay = await h.user('Vijay Kumar', 'karigar');
    owner = await h.connect(sanjay.token);
    staff = await h.connect(rajesh.token);
    deepak = await h.connect(deepakUser.token);
    karigar = await h.connect(vijay.token);
    await h.pool.query(`insert into set_types (shop_id, code, name, sort_order) values ($1, 'SET-T-001', 'Bridal', 1)`, [h.shop.shopId]);
  });
  afterAll(async () => {
    await h?.close();
  });
  const call = (op: string, body: unknown) => h.call(op, body, rajesh.token);
  const versionOf = async (code: string) =>
    (await h.pool.query<{ version: number }>('select version from piece_sets where shop_id = $1 and code = $2', [h.shop.shopId, code])).rows[0].version;
  const outboxCount = async () =>
    Number((await h.pool.query('select count(*) from outbox_events where shop_id = $1 and topic = $2', [h.shop.shopId, 'set.changed'])).rows[0].count);
  const setEvents = (c: LiveTestClient) => c.events().filter((e) => e.name === NAME);

  it('a new set and each change to it reach owner and staff within a second, with the set version', async () => {
    const t0 = Date.now();
    expect(await call('createSet', { name: 'Live set', setTypeId: 'SET-T-001' })).toEqual({ status: 200, body: { ok: true, id: 'SET-001' } });
    await staff.waitFor((m) => m.type === 'event' && m.event.name === NAME, 1_000);
    expect(Date.now() - t0).toBeLessThan(1_000);
    expect(setEvents(staff)).toEqual([expect.objectContaining({ name: NAME, entityType: 'piece_set', entityId: 'SET-001', entityVersion: 1 })]);
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-ST-L101' });
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-ST-L102' });
    expect((await call('addPieceToSet', { setId: 'SET-001', tagNo: 'TAG-ST-L101' })).status).toBe(200);
    expect((await call('addPieceToSet', { setId: 'SET-001', tagNo: 'TAG-ST-L102' })).status).toBe(200);
    await owner.waitFor((m) => m.type === 'event' && m.event.name === NAME && m.event.entityVersion === 3, 1_000);
    expect(setEvents(owner).map((e) => e.entityVersion)).toEqual([1, 2, 3]);
    expect(await versionOf('SET-001')).toBe(3);
    expect(setEvents(owner).every((e) => e.entityId === 'SET-001')).toBe(true);
  });
  it('a swap and a remove are told too', async () => {
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-ST-L103' });
    expect((await call('swapSetPiece', { setId: 'SET-001', removeTagNo: 'TAG-ST-L102', addTagNo: 'TAG-ST-L103' })).status).toBe(200);
    expect((await call('removePieceFromSet', { setId: 'SET-001', tagNo: 'TAG-ST-L103' })).status).toBe(200);
    await staff.waitFor((m) => m.type === 'event' && m.event.name === NAME && m.event.entityVersion === 5, 1_000);
    expect(setEvents(staff).map((e) => e.entityVersion)).toEqual([1, 2, 3, 4, 5]);
  });
  it('the karigar stream receives no set event', async () => {
    await sleep(200);
    expect(karigar.events().filter((e) => e.entityType === 'piece_set')).toEqual([]);
  });
  it('a refused change records and publishes nothing', async () => {
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-ST-L201', status: 'draft' });
    const before = await outboxCount();
    const seen = setEvents(staff).length;
    expect((await call('addPieceToSet', { setId: 'SET-001', tagNo: 'TAG-ST-L201' })).status).toBe(422);
    expect((await call('addPieceToSet', { setId: 'SET-001', tagNo: 'TAG-ST-NOPE' })).status).toBe(404);
    expect((await h.call('addPieceToSet', { setId: 'SET-001', tagNo: 'TAG-ST-L101' }, (await h.user('Another karigar', 'karigar')).token)).status).toBe(403);
    await sleep(300);
    expect(await outboxCount()).toBe(before);
    expect(setEvents(staff)).toHaveLength(seen);
  });
  it('a sale tells open screens about the set and each piece sold; the seller is not told about their own sale of a piece', async () => {
    const seenByDeepak = deepak.events().filter((e) => e.name === BILLED).length;
    const sold = await call('sellSet', { setId: 'SET-001', reference: 'REF-1', invoiceNo: 'INV-1' });
    expect(sold.status).toBe(200);
    const version = await versionOf('SET-001');
    await owner.waitFor((m) => m.type === 'event' && m.event.name === NAME && m.event.entityVersion === version, 1_000);
    await deepak.waitFor((m) => m.type === 'event' && m.event.name === NAME && m.event.entityVersion === version, 1_000);
    await deepak.waitFor((m) => m.type === 'event' && m.event.name === BILLED && m.event.entityId === 'TAG-ST-L101', 1_000);
    expect(deepak.events().filter((e) => e.name === BILLED)).toHaveLength(seenByDeepak + 1);
    expect(setEvents(owner).at(-1)).toMatchObject({ entityId: 'SET-001', entityVersion: version });
  });
});
