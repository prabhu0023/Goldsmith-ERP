/**
 * Helpers for the stop-the-line tests (EP-24): raise a problem through the real raiseProblem, read
 * a problem row and count the open problems on a target, sell or scrap a piece the way EP-26 and
 * EP-27 will (EP-22's updatePieceState inside a transaction), and hold a row lock so two calls
 * queue on it in a known order (S14).
 */
import type { PieceState, ProblemTargetKind } from '@goldsmith/shared';
import type pg from 'pg';
import { insertScoped } from '../../src/db/shop-context.js';
import { withTransaction } from '../../src/db/transaction.js';
import type { Tx } from '../../src/pipeline/operation-transaction.js';
import type { OperationCtx } from '../../src/pipeline/registry.js';
import { updatePieceState } from '../../src/stock/index.js';
import type { TestShop } from '../db/db-test-helpers.js';
import { sleep } from '../live/live-test-helpers.js';
import { type Harness, SERVER_NOW } from '../support/api-harness.js';
import type { Answer } from '../support/concurrency.js';
export const LOOSE = 'Two kemp stones cracked while setting';
export const UNDER = "Parcel is 138 mg under. Mahesh's last six averaged 31 mg. Please check.";
export const HALLMARK = 'Hallmark stamp does not match the HUID';
export const validationRefusal = { status: 400, body: { code: 'validation', message: 'Say what is wrong.', field: 'text' } };
type Caller = Pick<Harness, 'call'>;
/** raiseProblem as `session`. */
export function raise(h: Caller, session: string, targetKind: ProblemTargetKind, targetId: string, text: string = LOOSE): Promise<Answer> {
  return h.call('raiseProblem', { targetKind, targetId, text }, { session });
}
export interface StoredProblem {
  code: string;
  target_kind: string;
  parcel_code: string | null;
  job_code: string | null;
  tag_no: string | null;
  text: string;
  raised_by: string | null;
  raised_by_name: string | null;
  raised_by_role: string | null;
  raised_at: Date;
  status: string;
  cleared_by: string | null;
  cleared_by_name: string | null;
  cleared_at: Date | null;
}
const PROBLEM_SELECT = `select p.code, p.target_kind, pa.code as parcel_code, j.code as job_code, pi.tag_no, p.text, p.raised_by,
         p.raised_by_name, p.raised_by_role, p.raised_at, p.status, p.cleared_by, p.cleared_by_name, p.cleared_at
    from problems p
    left join parcels pa on pa.id = p.parcel_id
    left join karigar_jobs j on j.id = p.job_id
    left join pieces pi on pi.id = p.piece_id`;
/** The problem with this code in the shop, with its target by code. */
export async function problemRow(h: { pool: pg.Pool }, shop: TestShop, code: string): Promise<StoredProblem | undefined> {
  const { rows } = await h.pool.query<StoredProblem>(`${PROBLEM_SELECT} where p.shop_id = $1 and p.code = $2`, [shop.shopId, code]);
  return rows[0];
}
/** Every problem of the shop, by code. */
export async function problemsOf(h: { pool: pg.Pool }, shop: TestShop): Promise<StoredProblem[]> {
  const { rows } = await h.pool.query<StoredProblem>(`${PROBLEM_SELECT} where p.shop_id = $1 order by p.code`, [shop.shopId]);
  return rows;
}
const TARGET = {
  parcel: { table: 'parcels', column: 'parcel_id', key: 'code' },
  job: { table: 'karigar_jobs', column: 'job_id', key: 'code' },
  piece: { table: 'pieces', column: 'piece_id', key: 'tag_no' },
} as const;
/** Open problems on the target named by code or tag number. */
export async function openCount(h: { pool: pg.Pool }, shop: TestShop, kind: ProblemTargetKind, id: string): Promise<number> {
  const t = TARGET[kind];
  const { rows } = await h.pool.query<{ n: number }>(
    `select count(*)::int as n from problems p join ${t.table} x on x.id = p.${t.column}
      where p.shop_id = $1 and x.${t.key} = $2 and p.status = 'open'`,
    [shop.shopId, id],
  );
  return rows[0].n;
}
/** The target row's version (parcel and job by code, piece by tag number). */
export async function versionOf(h: { pool: pg.Pool }, shop: TestShop, kind: ProblemTargetKind, id: string): Promise<number> {
  const t = TARGET[kind];
  const { rows } = await h.pool.query<{ version: number }>(`select version from ${t.table} where shop_id = $1 and ${t.key} = $2`, [
    shop.shopId,
    id,
  ]);
  return rows[0].version;
}
export async function pieceState(h: { pool: pg.Pool }, shop: TestShop, tag: string) {
  const { rows } = await h.pool.query<{ status: PieceState; prev_status: PieceState | null; version: number }>(
    'select status, prev_status, version from pieces where shop_id = $1 and tag_no = $2',
    [shop.shopId, tag],
  );
  return rows[0];
}
/** An in-stock piece (or `status`) with no parcel; returns its uuid. */
export async function stockPiece(h: { pool: pg.Pool }, shop: TestShop, tagNo: string, status: PieceState = 'in_stock'): Promise<string> {
  return (
    await insertScoped<{ id: string }>(h.pool, shop, 'pieces', {
      tag_no: tagNo,
      name: 'Test piece',
      status,
      prev_status: status === 'stopped' ? 'in_stock' : null,
      gross_units: 486_500,
      stone_units: 70_600,
      in_stock_at: status === 'in_stock' ? new Date('2026-11-01T05:00:00Z') : null,
    })
  ).id;
}
export interface Person {
  id: string;
  name: string;
  role: 'owner' | 'staff' | 'karigar';
}
/** Run `fn` in a committed transaction as `by`, at the harness clock. */
export function asIn<T>(pool: pg.Pool, shop: TestShop, by: Person, fn: (tx: Tx, ctx: OperationCtx) => Promise<T>): Promise<T> {
  const ctx: OperationCtx = { by, at: SERVER_NOW, shop };
  return withTransaction(pool, (client) => fn({ client, afterCommit: () => {} }, ctx));
}
/** The sale EP-26 will make, through EP-22's updatePieceState: answers like an operation. */
export async function movePiece(pool: pg.Pool, shop: TestShop, by: Person, tag: string, to: 'billed' | 'scrapped'): Promise<Answer> {
  try {
    await asIn(pool, shop, by, (tx, ctx) => updatePieceState(tx, ctx, { tagNos: [tag], to, operation: to === 'billed' ? 'stock_out' : 'scrap' }));
    return { status: 200, body: { ok: true } };
  } catch (err) {
    return { status: 422, body: { code: 'rule_refused', message: (err as Error).message } };
  }
}
/** Backends (other than `blockers`) waiting on a lock one of `blockers` holds. */
async function waiterOn(pool: pg.Pool, blockers: readonly number[]): Promise<number> {
  const t0 = Date.now();
  for (;;) {
    const { rows } = await pool.query<{ pid: number }>(
      'select pid from pg_stat_activity where pid <> all($1::int[]) and pg_blocking_pids(pid) && $1::int[] order by pid limit 1',
      [blockers],
    );
    if (rows[0]) return rows[0].pid;
    if (Date.now() - t0 > 5_000) throw new Error('no call queued on the held lock within 5 s');
    await sleep(5);
  }
}
/**
 * Hold a lock with `hold` in an open transaction, start `calls` one after another so each queues
 * on it behind the one before, then commit: the calls take the lock in the order given.
 */
export async function inLockOrder(pool: pg.Pool, hold: (client: pg.PoolClient) => Promise<void>, calls: ReadonlyArray<() => Promise<Answer>>): Promise<Answer[]> {
  const holder = await pool.connect();
  const running: Array<Promise<Answer>> = [];
  try {
    await holder.query('begin');
    await hold(holder);
    const blockers = [(await holder.query<{ pid: number }>('select pg_backend_pid() as pid')).rows[0].pid];
    for (const call of calls) {
      running.push(call());
      blockers.push(await waiterOn(pool, blockers));
    }
    await holder.query('commit');
  } catch (err) {
    await holder.query('rollback').catch(() => {});
    throw err;
  } finally {
    holder.release();
  }
  return Promise.all(running);
}
/** clearProblem as `session`. */
export function clear(h: Caller, session: string, problemId: string): Promise<Answer> {
  return h.call('clearProblem', { problemId }, { session });
}
/** The user id of the shop's user with this name. */
export async function userIdOf(h: { pool: pg.Pool }, shop: TestShop, name: string): Promise<string> {
  const { rows } = await h.pool.query<{ id: string }>('select id from users where shop_id = $1 and name = $2', [shop.shopId, name]);
  return rows[0].id;
}
/** How many audit entries and outbox rows the shop has (a no-op clear adds neither). */
export async function writesOf(h: { pool: pg.Pool }, shop: TestShop): Promise<{ audits: number; outbox: number }> {
  const { rows } = await h.pool.query<{ audits: number; outbox: number }>(
    `select (select count(*)::int from audit_entries where shop_id = $1) as audits,
            (select count(*)::int from outbox_events where shop_id = $1) as outbox`,
    [shop.shopId],
  );
  return rows[0];
}
