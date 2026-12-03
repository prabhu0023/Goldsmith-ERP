/**
 * EP-25-S1 (edit proposals with their states) and EP-25-S6 (token rows) at the database level.
 * S1 AC5 (the seed's ED-101 and ED-102) is checked on the seeded database in test/db/seed.test.ts.
 */
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addPiece, columnsOf, describeDb, expectPgError, newShop, type TestShop, testPool } from '../db/db-test-helpers.js';
describeDb('edit proposal storage (EP-25-S1, S6)', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(3);
  });
  afterAll(async () => {
    await pool.end();
  });
  const addUser = async (shop: TestShop, name: string, role: string, phone: string): Promise<string> =>
    (
      await pool.query<{ id: string }>(
        'insert into users (shop_id, name, phone, email, role) values ($1, $2, $3, $4, $5) returning id',
        [shop.shopId, name, phone, `${name.split(' ')[0].toLowerCase()}-${shop.shopId}@example.com`, role],
      )
    ).rows[0].id;
  const insertEdit = (shop: TestShop, pieceId: string, values: Record<string, unknown>) => {
    const cols = ['shop_id', 'piece_id', ...Object.keys(values)];
    const params = [shop.shopId, pieceId, ...Object.values(values)];
    return pool.query<{ id: string }>(
      `insert into piece_edits (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
      params,
    );
  };
  const editRow = async (id: string) => (await pool.query('select * from piece_edits where id = $1', [id])).rows[0];
  it('S1 AC1: ED-102 keeps its weights in integer units, Rajesh as proposer, and no decision yet', async () => {
    const shop = await newShop(pool);
    const rajesh = await addUser(shop, 'Rajesh Verma', 'staff', '+91 98410 11111');
    const pieceId = await addPiece(pool, shop, 'TAG-8841');
    const at = new Date('2026-11-21T05:30:00Z');
    const { rows } = await insertEdit(shop, pieceId, {
      code: 'ED-102',
      field: 'grossG',
      before_units: 486500,
      after_units: 486100,
      reason: 'Re-weighed on the calibrated balance this morning.',
      proposed_by_id: rajesh,
      proposed_by_name: 'Rajesh Verma',
      proposed_at: at,
    });
    expect(await editRow(rows[0].id)).toMatchObject({
      field: 'grossG',
      before_units: 486500,
      after_units: 486100,
      before_count: null,
      after_count: null,
      status: 'proposed',
      proposed_by_id: rajesh,
      proposed_at: at,
      decided_by_id: null,
      decided_by_name: null,
      decided_at: null,
      void_reason: null,
    });
  });
  it('S1 AC2: ED-101 keeps its stone counts as whole numbers and no weight values', async () => {
    const shop = await newShop(pool);
    const pieceId = await addPiece(pool, shop, 'TAG-9012');
    const { rows } = await insertEdit(shop, pieceId, { code: 'ED-101', field: 'stoneCount', before_count: 4, after_count: 5 });
    expect(await editRow(rows[0].id)).toMatchObject({
      before_count: 4,
      after_count: 5,
      before_units: null,
      after_units: null,
      before_text: null,
      after_text: null,
    });
    const cols = await columnsOf(pool, 'piece_edits');
    expect(cols.before_count.type).toBe('integer');
    expect(cols.after_count.type).toBe('integer');
    for (const gone of ['token_ref', 'token_issued_at', 'expired_at']) expect(cols).not.toHaveProperty(gone);
    // A count in the text columns, or a negative count, is refused.
    await expectPgError(insertEdit(shop, pieceId, { code: 'ED-1', field: 'stoneCount', before_text: '4', after_text: '5' }), '23514');
    await expectPgError(insertEdit(shop, pieceId, { code: 'ED-2', field: 'stoneCount', before_count: 4, after_count: -1 }), '23514');
    await expectPgError(insertEdit(shop, pieceId, { code: 'ED-3', field: 'grossG', before_units: 486500, after_units: 0 }), '23514');
  });
  it('S1 AC3: a decided row needs its decider and time; a void row needs its reason', async () => {
    const shop = await newShop(pool);
    const sanjay = await addUser(shop, 'Sanjay Seth', 'owner', '+91 98410 33333');
    const pieceId = await addPiece(pool, shop, 'TAG-8841');
    const base = { field: 'name', before_text: 'Choker', after_text: 'Kundan Choker' };
    const at = new Date('2026-11-21T05:40:00Z');
    for (const status of ['applied', 'refused']) {
      await expectPgError(insertEdit(shop, pieceId, { ...base, code: `ED-${status}`, status, decided_at: at }), '23514');
      await expectPgError(insertEdit(shop, pieceId, { ...base, code: `ED-${status}-2`, status, decided_by_id: sanjay }), '23514');
      await insertEdit(shop, pieceId, { ...base, code: `ED-${status}-ok`, status, decided_by_id: sanjay, decided_at: at });
    }
    await expectPgError(insertEdit(shop, pieceId, { ...base, code: 'ED-void', status: 'void', decided_at: at }), '23514');
    await expectPgError(
      insertEdit(shop, pieceId, { ...base, code: 'ED-void-2', status: 'void', void_reason: 'lost', decided_at: at }),
      '23514',
    );
    await expectPgError(insertEdit(shop, pieceId, { ...base, code: 'ED-open', void_reason: 'sold' }), '23514');
    await insertEdit(shop, pieceId, { ...base, code: 'ED-void-ok', status: 'void', void_reason: 'sold', decided_at: at });
    // A proposer or decider from another shop is refused by the composite keys.
    const other = await newShop(pool);
    const stranger = await addUser(other, 'Other Owner', 'owner', '+91 98410 44444');
    await expectPgError(insertEdit(shop, pieceId, { ...base, code: 'ED-x', proposed_by_id: stranger }), '23503');
  });
  it('S6: a token row holds a hash, issue and expiry times, no use yet and no attempts', async () => {
    const shop = await newShop(pool);
    const pieceId = await addPiece(pool, shop, 'TAG-8841');
    const { rows } = await insertEdit(shop, pieceId, { code: 'ED-102', field: 'grossG', before_units: 486500, after_units: 486100 });
    const issued = new Date('2026-11-21T05:36:00Z');
    const expires = new Date('2026-11-21T05:46:00Z');
    const token = (
      await pool.query(
        `insert into edit_tokens (shop_id, edit_id, token_hash, issued_at, expires_at) values ($1, $2, 'hash', $3, $4) returning *`,
        [shop.shopId, rows[0].id, issued, expires],
      )
    ).rows[0];
    expect(token).toMatchObject({
      token_hash: 'hash',
      issued_at: issued,
      expires_at: expires,
      used_at: null,
      used_reason: null,
      expired_at: null,
      attempts: 0,
      sent_message_id: null,
    });
    expect(Object.keys(await columnsOf(pool, 'edit_tokens')).sort()).toEqual([
      'attempts',
      'edit_id',
      'expired_at',
      'expires_at',
      'id',
      'issued_at',
      'sent_message_id',
      'shop_id',
      'token_hash',
      'used_at',
      'used_reason',
    ]);
    // Used needs a reason from the list, and a reason needs a use time.
    await expectPgError(pool.query('update edit_tokens set used_at = $2 where id = $1', [token.id, expires]), '23514');
    await expectPgError(
      pool.query(`update edit_tokens set used_at = $2, used_reason = 'other' where id = $1`, [token.id, expires]),
      '23514',
    );
    await pool.query(`update edit_tokens set used_at = $2, used_reason = 'applied' where id = $1`, [token.id, expires]);
    await expectPgError(pool.query('update edit_tokens set attempts = -1 where id = $1', [token.id]), '23514');
    // A token for an edit of another shop is refused.
    const other = await newShop(pool);
    await expectPgError(
      pool.query(
        `insert into edit_tokens (shop_id, edit_id, token_hash, issued_at, expires_at) values ($1, $2, 'hash', $3, $4)`,
        [other.shopId, rows[0].id, issued, expires],
      ),
      '23503',
    );
  });
});
