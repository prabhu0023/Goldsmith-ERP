/**
 * Helpers for the EP-19 job operation tests over the production app: a shop of the test's own
 * (from the EP-18 pool helpers) with Lakshmi Devi as karigar KG-LD at 0.7%, a 22K purity and a
 * style, a pool opened at 812.5800 g, and readers for what the operations stored.
 */
import type { Harness } from '../support/api-harness.js';
import { newSession, newUser } from '../support/api-harness.js';
import { addLedgerEntry, newPoolApiShop, type PoolApiShop } from '../pool/pool-api-helpers.js';
import { addEntry, addPurity } from '../reference/reference-test-helpers.js';
import { addKarigar, addPiece } from '../db/db-test-helpers.js';
import { addParcel } from '../live/live-test-helpers.js';
import { loadShopContext } from '../../src/db/shop-context.js';
import { handOverJob } from '../../src/karigar-jobs/hand-over-job.js';
import { type JobSettlement, settleJob } from '../../src/karigar-jobs/settle-job.js';
import { runInTransaction, type Tx } from '../../src/pipeline/operation-transaction.js';
import type { OperationCtx } from '../../src/pipeline/registry.js';
import { SERVER_NOW } from '../support/api-harness.js';

export interface JobShop extends PoolApiShop {
  staffId: string;
}

/** A shop with a pool of `poolUnits` (812.5800 g unless told; 0 opens no pool entry). */
export async function newJobShop(h: Harness, { poolUnits = 8_125_800 }: { poolUnits?: number } = {}): Promise<JobShop> {
  const s = await newPoolApiShop(h);
  await h.pool.query(`update karigars set name = 'Lakshmi Devi' where id = $1`, [s.karigarId]);
  await addPurity(h.pool, s.shop, { code: 'PUR-001', label: '22K', fineness: 916 });
  await addEntry(h.pool, s.shop, 'styles', { code: 'STY-001', name: 'Chettinad haram' });
  await addEntry(h.pool, s.shop, 'categories', { code: 'CAT-001', name: 'Long haram' });
  if (poolUnits > 0) await addLedgerEntry(h.pool, s.shop, { kind: 'opening', deltaUnits: poolUnits, note: 'Opening balance' });
  const staff = await h.pool.query<{ id: string }>(`select id from users where shop_id = $1 and role = 'staff'`, [s.shop.shopId]);
  return { ...s, staffId: staff.rows[0].id };
}

/** Another karigar (Vijay Kumar, KG-VK) with a signed-in user. */
export async function addOtherKarigar(h: Harness, s: JobShop): Promise<{ karigarId: string; session: string; userId: string }> {
  const karigarId = await addKarigar(h.pool, s.shop, 'KG-VK');
  await h.pool.query(`update karigars set name = 'Vijay Kumar' where id = $1`, [karigarId]);
  const userId = await newUser(h.pool, s.shop, { name: 'Vijay Kumar', role: 'karigar', karigarId });
  return { karigarId, userId, session: await newSession(h.pool, s.shop, userId) };
}

/** The send of S2 AC1: 2 pieces of 22K at 80.0000 g, ± 0.5000 g, 162.4000 g issued, due 28 Nov 2026. */
export const sendInput = (s: JobShop, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  title: 'Chettinad long haram',
  brief: 'Chettinad long haram, Goddess Lakshmi centre',
  qty: 2,
  purityId: 'PUR-001',
  styleId: 'STY-001',
  categoryId: 'CAT-001',
  targetGrossG: '80.0000',
  targetNetG: '72.0000',
  toleranceG: '0.5000',
  karigarId: s.karigarCode,
  dueDate: '2026-11-28',
  goldIssuedG: '162.4000',
  ...over,
});

/** Send a job as staff; returns its code. */
export async function sendJob(h: Harness, s: JobShop, over: Record<string, unknown> = {}): Promise<string> {
  const res = await h.call('createOrderCopyAndJob', sendInput(s, over), { session: s.staff });
  if (res.status !== 200) throw new Error(`send failed: ${JSON.stringify(res.body)}`);
  return res.body.id as string;
}

/** Rows the send writes, counted in the shop. */
export async function sendCounts(h: Harness, s: JobShop): Promise<{ orderCopies: number; jobs: number; entries: number }> {
  const count = async (table: string) =>
    (await h.pool.query<{ n: number }>(`select count(*)::int as n from ${table} where shop_id = $1`, [s.shop.shopId])).rows[0].n;
  return { orderCopies: await count('order_copies'), jobs: await count('karigar_jobs'), entries: await count('pool_entries') };
}

export async function jobVersion(h: Harness, s: JobShop, code: string): Promise<number> {
  return (await h.pool.query<{ version: number }>('select version from karigar_jobs where shop_id = $1 and code = $2', [s.shop.shopId, code])).rows[0]
    .version;
}

export interface JobAudit {
  kind: string;
  entity_type: string;
  entity_id: string;
  reference: string | null;
  actor_name: string;
  actor_role: string;
  before_value: Record<string, unknown> | null;
  after_value: Record<string, unknown> | null;
}

/** The shop's audit entries about jobs, oldest first. */
export async function jobAudits(h: Harness, s: JobShop): Promise<JobAudit[]> {
  return (
    await h.pool.query<JobAudit>(
      `select kind, entity_type, entity_id, reference, actor_name, actor_role, before_value, after_value
         from audit_entries where shop_id = $1 and entity_type = 'job' order by at, id`,
      [s.shop.shopId],
    )
  ).rows;
}

/** A karigar with this code and name (0.7% allowance); returns its id. */
export async function addNamedKarigar(h: Harness, s: JobShop, code: string, name: string): Promise<string> {
  const id = await addKarigar(h.pool, s.shop, code);
  await h.pool.query('update karigars set name = $2 where id = $1', [id, name]);
  return id;
}

/** Asia/Kolkata midnight of a shop date, as the send stores due and confirmed dates. */
export const shopMidnight = (date: string): Date => new Date(`${date}T00:00:00+05:30`);

/**
 * A job written straight to the table, for the tracker and overdue reads. `dueDate` and
 * `confirmedDate` are shop dates; `cancelled` sets cancelled_at; `remindedAt` sets last_reminder_at.
 */
export async function addDeskJob(
  h: Harness,
  s: JobShop,
  values: {
    code: string;
    karigarId?: string;
    status?: string;
    dueDate: string;
    confirmedDate?: string;
    cancelled?: boolean;
    stopped?: boolean;
    remindedAt?: Date | string;
    title?: string;
  },
): Promise<string> {
  const { rows } = await h.pool.query<{ id: string }>(
    `insert into karigar_jobs (shop_id, code, karigar_id, title, qty, status, sent_at, due_date, confirmed_date, stopped,
       cancelled_at, last_reminder_at, target_gross_units, target_net_units, tolerance_units, gold_issued_units)
     values ($1, $2, $3, $4, 1, $5, $6, $7, $8, $9, $10, $11, 100000, 90000, 500, 100000) returning id`,
    [
      s.shop.shopId,
      values.code,
      values.karigarId ?? s.karigarId,
      values.title ?? `Job ${values.code}`,
      values.status ?? 'sent',
      new Date('2026-11-10T05:00:00Z'),
      shopMidnight(values.dueDate),
      values.confirmedDate ? shopMidnight(values.confirmedDate) : null,
      values.stopped ?? false,
      values.cancelled ? new Date('2026-11-20T05:00:00Z') : null,
      values.remindedAt ? new Date(values.remindedAt) : null,
    ],
  );
  return rows[0].id;
}

/** Accept (confirmed 26 Nov 2026), start and mark ready a sent job, as staff. */
export async function makeReady(h: Harness, s: JobShop, jobId: string): Promise<void> {
  const steps: Array<[string, Record<string, unknown>]> = [
    ['acceptJob', { confirmedDate: '2026-11-26' }],
    ['startJob', {}],
    ['markJobReady', {}],
  ];
  for (const [op, extra] of steps) {
    const res = await h.call(op, { jobId, version: await jobVersion(h, s, jobId), ...extra }, { session: s.staff });
    if (res.status !== 200) throw new Error(`${op} failed: ${JSON.stringify(res.body)}`);
  }
}

/** The owner's operation context in the shop, at the harness clock. */
export async function ownerCtx(h: Harness, s: JobShop): Promise<OperationCtx> {
  const shop = await loadShopContext(h.pool, s.shop.shopId);
  return { by: { id: s.ownerId, name: 'Sanjay Seth', role: 'owner' as const }, at: SERVER_NOW, shop };
}

/** Run `fn` in a transaction of its own as the owner, as the EP-20 / EP-23 services will. */
export async function asOwnerInTx<T>(h: Harness, s: JobShop, fn: (tx: Tx, ctx: OperationCtx) => Promise<T>): Promise<T> {
  const ctx = await ownerCtx(h, s);
  return runInTransaction(h.pool, (tx) => fn(tx, ctx), () => {});
}

/**
 * Send, make ready and hand over a job in parcel `parcelCode`, with pieces of these net weights
 * (units; stone 5.0000 g each) in the parcel; returns the job code.
 */
export async function handedOverJob(
  h: Harness,
  s: JobShop,
  parcelCode: string,
  pieceNetUnits: number[],
  over: Record<string, unknown> = {},
): Promise<string> {
  const jobId = await sendJob(h, s, over);
  await makeReady(h, s, jobId);
  const parcelId = await addParcel(h.pool, s.shop, parcelCode, s.karigarId);
  await asOwnerInTx(h, s, (tx, ctx) => handOverJob(tx, ctx, { jobCode: jobId, parcelCode }));
  const job = await h.pool.query<{ id: string }>('select id from karigar_jobs where shop_id = $1 and code = $2', [s.shop.shopId, jobId]);
  for (const [i, net] of pieceNetUnits.entries()) {
    const pieceId = await addPiece(h.pool, s.shop, `TAG-${parcelCode.slice(-3)}${i}`, { grossUnits: net + 50_000, stoneUnits: 50_000 });
    await h.pool.query('update pieces set job_id = $2, parcel_id = $3 where id = $1', [pieceId, job.rows[0].id, parcelId]);
  }
  return jobId;
}

/** Settle Job in a transaction of its own as the owner. */
export const settleAsOwner = (h: Harness, s: JobShop, jobCode: string): Promise<JobSettlement> =>
  asOwnerInTx(h, s, (tx, ctx) => settleJob(tx, ctx, jobCode));
