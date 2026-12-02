/**
 * Helpers for the EP-11 tests: a shop with the people of the stories (Sanjay Seth the owner,
 * Rajesh Verma and Deepak Rao on staff, karigars Vijay Kumar KG-04, Lakshmi Devi and Mahesh
 * Soni), the records events are about, a consumer scoped to the shop, and readers for the rows.
 */
import type pg from 'pg';
import { loadShopContext, type ShopContext } from '../../src/db/shop-context.js';
import { emitOutboxEvent, type OutboxTopic } from '../../src/jobs/outbox.js';
import { emitLiveEvent, type LiveEmit } from '../../src/live/emit-live-event.js';
import { createNotificationConsumer, type NotificationConsumer, type NotificationConsumerOptions } from '../../src/notifications/event-consumer.js';
import { silentLogger } from '../../src/observability/logger.js';
import { runInTransaction, type Tx } from '../../src/pipeline/operation-transaction.js';
import type { Clock } from '../../src/pipeline/server-clock.js';
import type { LiveTopic } from '@goldsmith/shared';
import { newShop, type TestShop } from '../db/db-test-helpers.js';
import { newUser } from '../support/api-harness.js';

type Queryable = pg.Pool | pg.PoolClient;

export interface Person {
  id: string;
  name: string;
}

export interface NotifyShop extends TestShop {
  ctx: ShopContext;
  sanjay: Person;
  rajesh: Person;
  deepak: Person;
  vijay: Person & { karigarId: string };
  lakshmi: Person & { karigarId: string };
  mahesh: Person & { karigarId: string };
}

async function karigar(pool: pg.Pool, shop: TestShop, code: string, name: string): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `insert into karigars (shop_id, code, name, email, wastage_bp) values ($1, $2, $3, lower($2) || '@example.test', 70) returning id`,
    [shop.shopId, code, name],
  );
  return rows[0].id;
}

/** A shop with the stories' people; the owner has an email address and a phone. */
export async function notifyShop(pool: pg.Pool, name = 'Notify test shop'): Promise<NotifyShop> {
  const shop = await newShop(pool, name);
  const person = async (n: string, role: 'owner' | 'staff', extra: { phone?: string; email?: string } = {}) => ({
    id: await newUser(pool, shop, { name: n, role, ...extra }),
    name: n,
  });
  const karigarPerson = async (n: string, code: string) => {
    const karigarId = await karigar(pool, shop, code, n);
    return { id: await newUser(pool, shop, { name: n, role: 'karigar', karigarId }), name: n, karigarId };
  };
  return {
    ...shop,
    ctx: await loadShopContext(pool, shop.shopId),
    sanjay: await person('Sanjay Seth', 'owner', { phone: '+91 98410 33333', email: 'sanjay.seth@example.com' }),
    rajesh: await person('Rajesh Verma', 'staff'),
    deepak: await person('Deepak Rao', 'staff'),
    vijay: await karigarPerson('Vijay Kumar', 'KG-04'),
    lakshmi: await karigarPerson('Lakshmi Devi', 'KG-02'),
    mahesh: await karigarPerson('Mahesh Soni', 'KG-07'),
  };
}

export function notifyConsumer(
  pool: pg.Pool,
  clock: Clock,
  shop: TestShop,
  opts: Partial<Omit<NotificationConsumerOptions, 'pool' | 'clock' | 'shopIds'>> = {},
): NotificationConsumer {
  return createNotificationConsumer({ pool, clock, log: () => {}, logger: silentLogger, ...opts, shopIds: [shop.shopId] });
}

export function inTx<T>(pool: pg.Pool, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return runInTransaction(pool, fn, () => {});
}

/** Record a live event as a service function would, in its own committed transaction. */
export function emitLive<T extends LiveTopic>(pool: pg.Pool, shop: NotifyShop, topic: T, event: LiveEmit<T>): Promise<void> {
  return inTx(pool, (tx) => emitLiveEvent(tx, shop.ctx, topic, event));
}

export function emitOutbox(pool: pg.Pool, shop: NotifyShop, topic: OutboxTopic, payload: Record<string, unknown>, at: Date): Promise<void> {
  return inTx(pool, (tx) => emitOutboxEvent(tx.client, shop.ctx, topic, payload, at));
}

export interface NotificationRow {
  id: string;
  code: string;
  recipient_user_id: string;
  kind: string;
  notice_group: string;
  source_event_name: string;
  source_key: string;
  entity_type: string | null;
  entity_id: string | null;
  variables: Record<string, unknown>;
  channel: string;
  status: string;
  created_at: Date;
  sent_at: Date | null;
  read_at: Date | null;
  attempts: number;
  last_error: string | null;
  provider_message_id: string | null;
  dedupe_key: string;
}

export async function notificationsOf(client: Queryable, shop: TestShop, kind?: string): Promise<NotificationRow[]> {
  const { rows } = await client.query<NotificationRow>(
    `select id, code, recipient_user_id, kind, notice_group, source_event_name, source_key, entity_type, entity_id, variables,
            channel, status, created_at, sent_at, read_at, attempts, last_error, provider_message_id, dedupe_key
       from notifications where shop_id = $1 and ($2::text is null or kind = $2) order by created_at, code`,
    [shop.shopId, kind ?? null],
  );
  return rows;
}

/** "Sanjay Seth app" per row, sorted, for comparing who got what. */
export function whoGot(rows: readonly NotificationRow[], shop: NotifyShop): string[] {
  const names = new Map(
    [shop.sanjay, shop.rajesh, shop.deepak, shop.vijay, shop.lakshmi, shop.mahesh].map((p) => [p.id, p.name] as const),
  );
  return rows.map((r) => `${names.get(r.recipient_user_id) ?? r.recipient_user_id} ${r.channel}`).sort();
}

/** A parcel from `karigarId` stopped on a mismatch: net 447.1620 g against 447.3000 g expected. */
export async function addMismatchParcel(pool: pg.Pool, shop: TestShop, code: string, karigarId: string): Promise<void> {
  const { rows } = await pool.query<{ id: string }>(
    `insert into parcels (shop_id, location_id, code, karigar_id, status, verdict, gap_net_units)
     values ($1, $2, $3, $4, 'stopped', 'mismatch', -1380) returning id`,
    [shop.shopId, shop.locationId, code, karigarId],
  );
  await pool.query(
    `insert into parcel_weighings (shop_id, location_id, parcel_id, position, label, gross_units, stone_units)
     values ($1, $2, $3, 1, 'All pieces', 4521620, 50000)`,
    [shop.shopId, shop.locationId, rows[0].id],
  );
}

export async function addKarigarJobFor(
  pool: pg.Pool,
  shop: NotifyShop,
  code: string,
  karigarId: string,
  values: { title?: string; status?: string; dueDate?: string | null } = {},
): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `insert into karigar_jobs (shop_id, code, title, karigar_id, status, due_date, target_gross_units, target_net_units,
       tolerance_units, gold_issued_units)
     values ($1, $2, $3, $4, $5, $6, 100000, 90000, 500, 100000) returning id`,
    [shop.shopId, code, values.title ?? 'Gold bangle', karigarId, values.status ?? 'accepted', values.dueDate ? new Date(values.dueDate) : null],
  );
  return rows[0].id;
}

export async function addNotifyLead(pool: pg.Pool, shop: NotifyShop, code: string, title: string, state = 'needs_glance'): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `insert into leads (shop_id, code, title, source, state, arrived_at, customer_name, phone)
     values ($1, $2, $3, 'whatsapp', $4, now(), 'Priya Sharma', '+91 90000 00001') returning id`,
    [shop.shopId, code, title, state],
  );
  return rows[0].id;
}

export async function setSettings(pool: pg.Pool, shop: TestShop, set: string, values: unknown[] = []): Promise<void> {
  await pool.query(`update settings set ${set} where shop_id = $1`, [shop.shopId, ...values]);
}
