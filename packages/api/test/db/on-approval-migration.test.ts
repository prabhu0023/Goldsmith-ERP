import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createPool } from '../../src/db/connection.js';
import { migrate } from '../../src/db/migrator.js';
import { addPiece, createTempDatabase, describeDb, expectPgError, newShop, type TestShop } from './db-test-helpers.js';
const REAL = fileURLToPath(new URL('../../migrations/', import.meta.url));
const ON_APPROVAL = '20261214T1000_on_approval.sql';
const KINDS = [
  'approval_created',
  'approval_piece_returned',
  'approval_return_mismatch',
  'approval_return_decided',
  'approval_piece_sold',
  'approval_closed',
  'approval_return_reminded',
  'approval_overdue',
];
const TEMPLATES = ['approval_overdue', 'approval_return_mismatch', 'approval_return_reminder'];
describeDb('on approval migration (on_approval state, approvals, approval_pieces, audit kinds, templates)', () => {
  let db: { url: string; drop(): Promise<void> };
  let pool: pg.Pool;
  let before: string;
  beforeEach(async () => {
    db = await createTempDatabase();
    pool = createPool(db.url, 2);
    // Every real migration except this one: the database as it was before jewellery could go on approval.
    before = mkdtempSync(join(tmpdir(), 'gs-before-on-approval-'));
    for (const file of readdirSync(REAL)) if (file !== ON_APPROVAL) copyFileSync(join(REAL, file), join(before, file));
    await migrate(pool, before);
  });
  afterEach(async () => {
    await pool.end();
    await db.drop();
    rmSync(before, { recursive: true, force: true });
  });
  const one = async (sql: string, values: unknown[]): Promise<string> => (await pool.query<{ id: string }>(sql, values)).rows[0].id;
  const addUser = (shop: TestShop, role = 'owner', phone = '+91 90000 00009') =>
    one(
      `insert into users (shop_id, name, phone, email, role) values ($1, 'Sanjay Seth', $2, $3, $4) returning id`,
      [shop.shopId, phone, `${role}${phone.slice(-2)}@example.com`, role],
    );
  const addCustomer = (shop: TestShop, code = 'CU-801') =>
    one(`insert into customers (shop_id, code, name, phone, customer_group) values ($1, $2, 'Mrs Nair', $3, 'Regular') returning id`, [
      shop.shopId,
      code,
      `+9198401${code.slice(-4)}`,
    ]);
  const addMemo = (shop: TestShop, customerId: string, userId: string, code: string) =>
    one(
      `insert into approvals (shop_id, code, customer_id, due_date, created_by, created_at)
       values ($1, $2, $3, '2026-12-20', $4, now()) returning id`,
      [shop.shopId, code, customerId, userId],
    );
  const addLine = (shop: TestShop, memoId: string, pieceId: string, position: number, status = 'out') =>
    pool.query(
      `insert into approval_pieces (shop_id, approval_id, piece_id, position, status, gross_units, stone_units)
       values ($1, $2, $3, $4, $5, 486500, 70600)`,
      [shop.shopId, memoId, pieceId, position, status],
    );
  const templatesOf = async (shopId: string): Promise<Array<{ kind: string; notice_group: string; whatsapp_template_ref: string | null }>> =>
    (
      await pool.query(
        `select kind, notice_group, whatsapp_template_ref from notification_templates where shop_id = $1 and kind like 'approval_%' order by kind`,
        [shopId],
      )
    ).rows;

  it('applies on a database with data, and keeps its pieces and their history', async () => {
    const shop = await newShop(pool);
    const owner = await addUser(shop);
    const piece = await addPiece(pool, shop, 'TAG-9001');
    await pool.query(
      `insert into piece_state_transitions (shop_id, piece_id, from_status, to_status, actor_user_id, actor_name, at, operation)
       values ($1, $2, 'draft', 'in_stock', $3, 'Sanjay Seth', now(), 'parcel_release')`,
      [shop.shopId, piece, owner],
    );
    await migrate(pool, REAL);
    expect((await pool.query('select status from pieces where id = $1', [piece])).rows).toEqual([{ status: 'in_stock' }]);
    expect((await pool.query('select count(*)::int as n from piece_state_transitions where piece_id = $1', [piece])).rows).toEqual([{ n: 1 }]);
    expect((await pool.query('select count(*)::int as n from approvals')).rows).toEqual([{ n: 0 }]);
  });

  it('lets a piece be on_approval and its transition be recorded, and still refuses an unknown status', async () => {
    const shop = await newShop(pool);
    const owner = await addUser(shop);
    const piece = await addPiece(pool, shop, 'TAG-9002');
    await expectPgError(pool.query(`update pieces set status = 'on_approval' where id = $1`, [piece]), '23514');
    await migrate(pool, REAL);
    await pool.query(`update pieces set status = 'on_approval' where id = $1`, [piece]);
    const move = (from: string, to: string) =>
      pool.query(
        `insert into piece_state_transitions (shop_id, piece_id, from_status, to_status, actor_user_id, actor_name, at, operation)
         values ($1, $2, $3, $4, $5, 'Sanjay Seth', now(), 'approval_create')`,
        [shop.shopId, piece, from, to, owner],
      );
    await move('in_stock', 'on_approval');
    await move('on_approval', 'billed');
    await expectPgError(pool.query(`update pieces set status = 'lent' where id = $1`, [piece]), '23514');
    await expectPgError(move('in_stock', 'lent'), '23514');
    await expectPgError(move('lent', 'in_stock'), '23514');
  });

  it('refuses a second open line for one piece, and allows a returned line plus a new open line', async () => {
    const shop = await newShop(pool);
    const owner = await addUser(shop);
    const customer = await addCustomer(shop);
    const piece = await addPiece(pool, shop, 'TAG-9003');
    await migrate(pool, REAL);
    const first = await addMemo(shop, customer, owner, 'APR-2026-001');
    const second = await addMemo(shop, customer, owner, 'APR-2026-002');
    await addLine(shop, first, piece, 0);
    await expectPgError(addLine(shop, second, piece, 0), '23505');
    await pool.query(`update approval_pieces set status = 'held', held_at = now(), held_gross_units = 486499 where approval_id = $1`, [first]);
    await expectPgError(addLine(shop, second, piece, 0), '23505');
    await pool.query(`update approval_pieces set status = 'returned', returned_at = now() where approval_id = $1`, [first]);
    await addLine(shop, second, piece, 0);
    expect((await pool.query(`select count(*)::int as n from approval_pieces where piece_id = $1`, [piece])).rows).toEqual([{ n: 2 }]);
  });

  it('keeps a memo to one code per shop, closed only with a closed time, and to a customer and user of its own shop', async () => {
    const shop = await newShop(pool);
    const other = await newShop(pool, 'Other shop');
    const owner = await addUser(shop);
    const customer = await addCustomer(shop);
    const foreignCustomer = await addCustomer(other);
    await migrate(pool, REAL);
    const memo = await addMemo(shop, customer, owner, 'APR-2026-001');
    await expectPgError(addMemo(shop, customer, owner, 'APR-2026-001'), '23505');
    await expectPgError(addMemo(shop, foreignCustomer, owner, 'APR-2026-002'), '23503');
    await expectPgError(pool.query(`update approvals set status = 'closed' where id = $1`, [memo]), '23514');
    await expectPgError(pool.query(`update approvals set closed_at = now() where id = $1`, [memo]), '23514');
    await pool.query(`update approvals set status = 'closed', closed_at = now() where id = $1`, [memo]);
    expect((await pool.query('select version from approvals where id = $1', [memo])).rows).toEqual([{ version: 2 }]);
  });

  it('checks a held line has its weight and a sold line has its sale', async () => {
    const shop = await newShop(pool);
    const owner = await addUser(shop);
    const customer = await addCustomer(shop);
    const piece = await addPiece(pool, shop, 'TAG-9004');
    await migrate(pool, REAL);
    const memo = await addMemo(shop, customer, owner, 'APR-2026-001');
    await expectPgError(addLine(shop, memo, piece, 0, 'held'), '23514');
    await expectPgError(addLine(shop, memo, piece, 0, 'sold'), '23514');
    await expectPgError(addLine(shop, memo, piece, 0, 'lost'), '23514');
  });

  it('accepts the eight approval audit kinds and entity type, and still refuses an unknown kind', async () => {
    const shop = await newShop(pool);
    const owner = await addUser(shop);
    await migrate(pool, REAL);
    const entry = (kind: string, entityType = 'approval') =>
      pool.query(
        `insert into audit_entries (shop_id, code, actor_id, actor_name, actor_role, kind, summary, entity_type, entity_id)
         values ($1, $2, $4, 'Sanjay Seth', 'owner', $3, 'On approval', $5, 'APR-2026-001')`,
        [shop.shopId, `AU-${kind}-${entityType}`, kind, owner, entityType],
      );
    for (const kind of KINDS) await entry(kind);
    await entry('lead_sold_from_stock', 'lead');
    await expectPgError(entry('approval_given_away'), '23514');
    await expectPgError(entry('approval_created', 'memo'), '23514');
  });

  it('adds the three notification templates for an existing shop and for a shop created afterwards', async () => {
    const existing = await newShop(pool, 'Existing shop');
    expect(await templatesOf(existing.shopId)).toEqual([]);
    await migrate(pool, REAL);
    const expected = [
      { kind: 'approval_overdue', notice_group: 'late', whatsapp_template_ref: null },
      { kind: 'approval_return_mismatch', notice_group: 'signature', whatsapp_template_ref: null },
      { kind: 'approval_return_reminder', notice_group: 'signature', whatsapp_template_ref: null },
    ];
    expect(await templatesOf(existing.shopId)).toEqual(expected);
    const later = await newShop(pool, 'Later shop');
    expect(await templatesOf(later.shopId)).toEqual(expected);
    // The kinds other migrations seed are still there for both.
    for (const shop of [existing, later]) {
      const kinds = (await pool.query<{ kind: string }>('select kind from notification_templates where shop_id = $1', [shop.shopId])).rows.map((r) => r.kind);
      expect(kinds).toEqual(expect.arrayContaining(['parcel_mismatch', 'password_reset', 'ops_alert', 'deletion_request_open', 'access_review_due', ...TEMPLATES]));
    }
  });
});
