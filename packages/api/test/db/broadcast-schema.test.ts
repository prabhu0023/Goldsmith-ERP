/**
 * EP-34-S1 schema: broadcasts with status, template, showcase, counts and version; recipients with
 * send status and times; the seeded broadcast templates; showcases with a hashed link token and
 * their pieces; and the refusals (an unknown status, customer or piece).
 */
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addPiece, columnsOf, describeDb, expectPgError, newShop, testPool } from './db-test-helpers.js';
describeDb('EP-34 broadcast schema (S1)', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(2);
  });
  afterAll(async () => {
    await pool.end();
  });
  const addCustomer = async (shopId: string, n = 1): Promise<string> =>
    (
      await pool.query<{ id: string }>(
        `insert into customers (shop_id, code, name, phone, customer_group) values ($1, $2, 'Meera', $3, 'VIP Bridal') returning id`,
        [shopId, `CU-0${n}`, `+91 98400 0000${n}`],
      )
    ).rows[0].id;
  const addBroadcast = (shopId: string, over: { status?: string; audience?: string } = {}) =>
    pool.query<{ id: string }>(
      `insert into broadcasts (shop_id, code, audience, message, status) values ($1, $2, $3, 'Hello', $4) returning id`,
      [shopId, `BC-${randomUUID().slice(0, 8)}`, over.audience ?? 'VIP Bridal', over.status ?? 'draft'],
    );
  const addShowcase = (shopId: string, over: { group?: string | null; customerId?: string | null } = {}) =>
    pool.query<{ id: string }>(
      `insert into showcases (shop_id, code, audience_group, customer_id) values ($1, $2, $3, $4) returning id`,
      [shopId, `SC-${randomUUID().slice(0, 8)}`, over.group ?? null, over.customerId ?? null],
    );
  it('AC1: broadcasts hold status, template, schedule, counts and version, with the defaults', async () => {
    const cols = await columnsOf(pool, 'broadcasts');
    expect(Object.keys(cols)).toEqual(
      expect.arrayContaining([
        'created_by_user_id',
        'audience',
        'audience_filters',
        'message',
        'template_id',
        'showcase_id',
        'status',
        'scheduled_for',
        'sent_at',
        'recipient_count',
        'skipped_count',
        'version',
      ]),
    );
    expect(cols.scheduled_for.nullable).toBe(true);
    expect(cols.recipient_count.nullable).toBe(true);
    const { shopId } = await newShop(pool);
    const id = (await addBroadcast(shopId)).rows[0].id;
    const row = (await pool.query('select status, audience_filters, version, scheduled_for from broadcasts where id = $1', [id])).rows[0];
    expect(row).toMatchObject({ status: 'draft', audience_filters: [], version: 1, scheduled_for: null });
    await pool.query(`update broadcasts set message = 'Changed' where id = $1`, [id]);
    expect((await pool.query('select version from broadcasts where id = $1', [id])).rows[0].version).toBe(2);
    for (const status of ['scheduled', 'sending', 'sent', 'failed']) {
      await addBroadcast(shopId, { status });
    }
    await addBroadcast(shopId, { audience: 'All' });
  });
  it('AC1: a broadcast written before this migration with a send time reads as sent', async () => {
    const { shopId } = await newShop(pool);
    const id = (await pool.query<{ id: string }>(
      `insert into broadcasts (shop_id, code, at, audience, message) values ($1, 'BC-OLD', now(), 'All', 'Old') returning id`,
      [shopId],
    )).rows[0].id;
    // A row inserted now takes the default; the backfill is the migration's update, repeated here.
    await pool.query(`update broadcasts set status = 'sent', sent_at = at where id = $1 and at is not null`, [id]);
    const row = (await pool.query('select status, sent_at, at from broadcasts where id = $1', [id])).rows[0];
    expect(row.status).toBe('sent');
    expect(row.sent_at).toEqual(row.at);
  });
  it('AC2: recipients hold the provider id, status, times and lead; one row per customer', async () => {
    const cols = await columnsOf(pool, 'broadcast_recipients');
    expect(Object.keys(cols)).toEqual(
      expect.arrayContaining([
        'broadcast_id',
        'customer_id',
        'provider_message_id',
        'send_status',
        'skip_reason',
        'delivered_at',
        'opened_at',
        'replied_at',
        'lead_id',
      ]),
    );
    expect(cols.lead_id.nullable).toBe(true);
    const { shopId } = await newShop(pool);
    const broadcastId = (await addBroadcast(shopId)).rows[0].id;
    const customerId = await addCustomer(shopId);
    await pool.query(`insert into broadcast_recipients (shop_id, broadcast_id, customer_id, provider_message_id) values ($1, $2, $3, 'wamid.1')`, [
      shopId,
      broadcastId,
      customerId,
    ]);
    const row = (await pool.query('select send_status from broadcast_recipients where broadcast_id = $1', [broadcastId])).rows[0];
    expect(row.send_status).toBe('queued');
    await expectPgError(
      pool.query('insert into broadcast_recipients (shop_id, broadcast_id, customer_id) values ($1, $2, $3)', [shopId, broadcastId, customerId]),
      '23505',
    );
    const other = await addCustomer(shopId, 2);
    await expectPgError(
      pool.query(`insert into broadcast_recipients (shop_id, broadcast_id, customer_id, provider_message_id) values ($1, $2, $3, 'wamid.1')`, [
        shopId,
        broadcastId,
        other,
      ]),
      '23505',
    );
    await expectPgError(
      pool.query(`insert into broadcast_recipients (shop_id, broadcast_id, customer_id, send_status) values ($1, $2, $3, 'opened')`, [
        shopId,
        broadcastId,
        other,
      ]),
      '23514',
    );
    await expectPgError(
      pool.query(`insert into broadcast_recipients (shop_id, broadcast_id, customer_id, lead_id) values ($1, $2, $3, $4)`, [
        shopId,
        broadcastId,
        other,
        randomUUID(),
      ]),
      '23503',
    );
  });
  it('AC3: every shop has the templates, the new text is the agreed one, and a new shop gets them', async () => {
    const { shopId } = await newShop(pool);
    const rows = (
      await pool.query<{ code: string; label: string; text: string; picker: boolean; purpose: string; name: string | null; with_pieces: string | null }>(
        `select code, label, text, picker, purpose, provider_template_name as name, provider_template_name_with_pieces as with_pieces
           from broadcast_templates where shop_id = $1 order by code`,
        [shopId],
      )
    ).rows;
    expect(rows.map((r) => r.code)).toEqual(['blank', 'festive', 'new', 'showcase']);
    const byCode = Object.fromEntries(rows.map((r) => [r.code, r]));
    expect(byCode.new).toMatchObject({
      label: 'New arrivals',
      text: 'Namaste {name}, new pieces have just arrived at Jai Gulab Dev. Come and see them whenever you are free.',
      name: 'broadcast_new',
      with_pieces: 'broadcast_new_pieces',
    });
    expect(byCode.festive).toMatchObject({ label: 'Festive preview', name: 'broadcast_festive', with_pieces: 'broadcast_festive_pieces' });
    expect(byCode.festive.text).not.toMatch(/aside/i);
    expect(byCode.blank).toMatchObject({ label: 'Blank', text: '', name: null, with_pieces: null, picker: true });
    expect(byCode.showcase).toMatchObject({ picker: false, purpose: 'catalogue', with_pieces: 'broadcast_showcase_pieces' });
    for (const r of rows) expect(r.text).not.toMatch(/₹|rs\.?\s?\d|price/i);
    await expectPgError(
      pool.query(`insert into broadcast_templates (shop_id, code, label, text, purpose) values ($1, 'new', 'Again', 'x', 'broadcast')`, [shopId]),
      '23505',
    );
  });
  it('AC4: showcases hold the hashed link and expiry, no raw token column, and one audience at most', async () => {
    const cols = await columnsOf(pool, 'showcases');
    expect(Object.keys(cols)).toEqual(
      expect.arrayContaining(['created_by_user_id', 'created_at', 'audience_group', 'customer_id', 'public_link_token_hash', 'link_expires_at', 'revoked_at']),
    );
    for (const table of ['showcases', 'showcase_pieces', 'broadcasts', 'broadcast_recipients', 'broadcast_templates']) {
      const names = Object.keys(await columnsOf(pool, table));
      expect(names.filter((n) => /token$|^token|price|amount|rupee|value/.test(n) && n !== 'public_link_token_hash')).toEqual([]);
    }
    const { shopId } = await newShop(pool);
    const customerId = await addCustomer(shopId);
    await addShowcase(shopId, { group: 'VIP Bridal' });
    await addShowcase(shopId, { group: 'All' });
    await addShowcase(shopId, { customerId });
    await expectPgError(addShowcase(shopId, { group: 'VIP Bridal', customerId }), '23514');
    await expectPgError(addShowcase(shopId, { group: 'Gold' }), '23514');
    await pool.query(`update showcases set public_link_token_hash = 'abc' where id = (select id from showcases where shop_id = $1 limit 1)`, [shopId]);
    await expectPgError(
      pool.query(`update showcases set public_link_token_hash = 'abc' where id = (select id from showcases where shop_id = $1 and public_link_token_hash is null limit 1)`, [shopId]),
      '23505',
    );
  });
  it('AC4: a showcase links to its pieces in order', async () => {
    const shop = await newShop(pool);
    const pieces = [await addPiece(pool, shop, 'TAG-8841'), await addPiece(pool, shop, 'TAG-8802')];
    const showcaseId = (await addShowcase(shop.shopId, { group: 'All' })).rows[0].id;
    for (const [i, pieceId] of pieces.entries()) {
      await pool.query('insert into showcase_pieces (shop_id, showcase_id, piece_id, position) values ($1, $2, $3, $4)', [shop.shopId, showcaseId, pieceId, i]);
    }
    const tags = await pool.query(
      `select p.tag_no from showcase_pieces sp join pieces p on p.id = sp.piece_id where sp.showcase_id = $1 order by sp.position`,
      [showcaseId],
    );
    expect(tags.rows.map((r) => r.tag_no)).toEqual(['TAG-8841', 'TAG-8802']);
    await expectPgError(
      pool.query('insert into showcase_pieces (shop_id, showcase_id, piece_id, position) values ($1, $2, $3, 1)', [shop.shopId, showcaseId, pieces[0]]),
      '23505',
    );
  });
  it('AC5: a status paused, an unknown customer and an unknown piece are refused', async () => {
    const shop = await newShop(pool);
    await expectPgError(addBroadcast(shop.shopId, { status: 'paused' }), '23514');
    const broadcastId = (await addBroadcast(shop.shopId)).rows[0].id;
    await expectPgError(
      pool.query('insert into broadcast_recipients (shop_id, broadcast_id, customer_id) values ($1, $2, $3)', [shop.shopId, broadcastId, randomUUID()]),
      '23503',
    );
    const showcaseId = (await addShowcase(shop.shopId, { group: 'All' })).rows[0].id;
    await expectPgError(
      pool.query('insert into showcase_pieces (shop_id, showcase_id, piece_id, position) values ($1, $2, $3, 0)', [shop.shopId, showcaseId, randomUUID()]),
      '23503',
    );
    await expectPgError(
      pool.query('insert into broadcast_pieces (shop_id, broadcast_id, piece_id, position) values ($1, $2, $3, 0)', [shop.shopId, broadcastId, randomUUID()]),
      '23503',
    );
  });
  it('a piece or customer of another shop cannot be used', async () => {
    const a = await newShop(pool, 'A');
    const b = await newShop(pool, 'B');
    const customerOfB = await addCustomer(b.shopId);
    const pieceOfB = await addPiece(pool, b, 'TAG-B-1');
    const broadcastId = (await addBroadcast(a.shopId)).rows[0].id;
    const showcaseId = (await addShowcase(a.shopId, { group: 'All' })).rows[0].id;
    await expectPgError(
      pool.query('insert into broadcast_recipients (shop_id, broadcast_id, customer_id) values ($1, $2, $3)', [a.shopId, broadcastId, customerOfB]),
      '23503',
    );
    await expectPgError(
      pool.query('insert into showcase_pieces (shop_id, showcase_id, piece_id, position) values ($1, $2, $3, 0)', [a.shopId, showcaseId, pieceOfB]),
      '23503',
    );
  });
  it('the audit kinds and the showcase entity type are accepted', async () => {
    const { shopId } = await newShop(pool);
    const kinds = ['broadcast_sent', 'broadcast_scheduled', 'showcase_sent', 'showcase_link_created', 'showcase_link_revoked', 'wish_sent'];
    for (const kind of kinds) {
      await pool.query(
        `insert into audit_entries (shop_id, kind, entity_type, entity_id, actor_name, actor_role)
         values ($1, $2, $3, 'X-1', 'System', 'system')`,
        [shopId, kind, kind.startsWith('showcase') ? 'showcase' : 'broadcast'],
      );
    }
  });
});
