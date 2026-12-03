/**
 * Set-up for the Staff Today tests (EP-31): a parcel shop (Rajesh Verma staff, Sanjay Seth owner,
 * Mahesh Soni) with Lakshmi Devi and Vijay Kumar added, parcels in each state, leads at a given
 * age, and the reads as Rajesh. Times are relative to the harness clock SERVER_NOW.
 */
import type { OperationResult } from '@goldsmith/shared';
import { expect } from 'vitest';
import { addKarigar, type TestShop } from '../db/db-test-helpers.js';
import { addHandedParcel, addDraftPiece, type ParcelShop, recordArrival } from '../parcels/parcel-test-helpers.js';
import { type Harness, newSession, newUser, SERVER_NOW } from '../support/api-harness.js';
export type Card = OperationResult<'readTodayCards'>['cards'][number];
export const HOUR = 3_600_000;
export const MIN = 60_000;
export const DAY = 24 * HOUR;
/** A moment `ms` before the harness clock. */
export const before = (ms: number): Date => new Date(SERVER_NOW.getTime() - ms);
/** The cards the session gets. */
export async function cardsOf(h: Harness, session: string): Promise<Card[]> {
  const res = await h.call('readTodayCards', {}, { session });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { cards: Card[] }).cards;
}
/** Lakshmi Devi (KG-01) as a karigar of the shop; returns her karigars.id. */
export async function addLakshmi(h: Harness, shop: TestShop): Promise<string> {
  const id = await addKarigar(h.pool, shop, 'KG-01');
  await h.pool.query(`update karigars set name = 'Lakshmi Devi' where id = $1`, [id]);
  return id;
}
/** Vijay Kumar (KG-VK) with a signed-in user. */
export async function addVijay(h: Harness, shop: TestShop): Promise<{ karigarId: string; session: string }> {
  const karigarId = await addKarigar(h.pool, shop, 'KG-VK');
  await h.pool.query(`update karigars set name = 'Vijay Kumar' where id = $1`, [karigarId]);
  const userId = await newUser(h.pool, shop, { name: 'Vijay Kumar', role: 'karigar', karigarId });
  return { karigarId, session: await newSession(h.pool, shop, userId) };
}
/**
 * An open parcel from `karigarId`, arrived `arrivedAgoMs` before the clock. `weighed` records the
 * arrival (one weighing and the 12-item list); `tagged` adds that many draft pieces from
 * `firstTag` on (TAG-9101 by default).
 */
export async function openParcel(
  h: Harness,
  s: ParcelShop,
  code: string,
  karigarId: string,
  opts: { arrivedAgoMs?: number; weighed?: boolean; tagged?: number; firstTag?: number } = {},
): Promise<string> {
  const id = await addHandedParcel(h, s, code, { karigarId, arrivedAt: before(opts.arrivedAgoMs ?? HOUR) });
  if (opts.weighed ?? true) {
    const res = await recordArrival(h, s, code);
    if (res.status !== 200) throw new Error(`arrival of ${code} answered ${res.status} ${JSON.stringify(res.body)}`);
  }
  for (let i = 0; i < (opts.tagged ?? 0); i += 1) await addDraftPiece(h, s, id, `TAG-${(opts.firstTag ?? 9101) + i}`);
  return id;
}
/** A lead row as the intake leaves it, arrived `arrivedAgoMs` before the clock. */
export async function addLead(
  h: Harness,
  shop: TestShop,
  code: string,
  arrivedAgoMs: number,
  values: { state?: string; customer?: string; title?: string } = {},
): Promise<void> {
  await h.pool.query(
    `insert into leads (shop_id, code, title, source, state, arrived_at, customer_name, lost_reason)
     values ($1, $2, $3, 'whatsapp', $4, $5, $6, case when $4 = 'lost' then 'Went elsewhere' end)`,
    [shop.shopId, code, values.title ?? `Lead ${code}`, values.state ?? 'opened', before(arrivedAgoMs), values.customer ?? 'Ramesh Sharma'],
  );
}
/** The shop's lead SLA, in clock hours. */
export async function setLeadSla(h: Harness, shop: TestShop, hours: number): Promise<void> {
  await h.pool.query('update settings set lead_sla_hours = $2 where shop_id = $1', [shop.shopId, hours]);
}
