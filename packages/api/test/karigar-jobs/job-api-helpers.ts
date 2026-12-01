/**
 * Helpers for the EP-19 job operation tests over the production app: a shop of the test's own
 * (from the EP-18 pool helpers) with Lakshmi Devi as karigar KG-LD at 0.7%, a 22K purity and a
 * style, a pool opened at 812.5800 g, and readers for what the operations stored.
 */
import type { Harness } from '../support/api-harness.js';
import { newSession, newUser } from '../support/api-harness.js';
import { addLedgerEntry, newPoolApiShop, type PoolApiShop } from '../pool/pool-api-helpers.js';
import { addEntry, addPurity } from '../reference/reference-test-helpers.js';
import { addKarigar } from '../db/db-test-helpers.js';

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
