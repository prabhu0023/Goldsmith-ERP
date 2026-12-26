/**
 * Shared set-up for the lead operation tests (EP-28): the production app with the owner Sanjay
 * Seth, the staff Rajesh Verma (the harness user) and Deepak Rao, and the karigar Vijay Kumar,
 * plus a second app on a freshly seeded temp database (the 11 seed leads LD-2026-201 to 213) for
 * the criteria written against the seed. Both run on the fixed server clock SERVER_NOW.
 */
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type pg from 'pg';
import { createApp } from '../../src/app.js';
import { createSessionResolver } from '../../src/auth/session-store.js';
import { loadConfig } from '../../src/config.js';
import { createPool } from '../../src/db/connection.js';
import { migrate } from '../../src/db/migrator.js';
import { seedPrototype } from '../../src/db/seed/seed-database.js';
import { type InboundMessageInput, intakeInboundMessage } from '../../src/leads/intake.js';
import { runInTransaction } from '../../src/pipeline/operation-transaction.js';
import { fixedClock } from '../../src/pipeline/server-clock.js';
import { type CustomersHarness, startCustomersHarness } from '../customers/customer-test-helpers.js';
import { createTempDatabase, type TestShop } from '../db/db-test-helpers.js';
import { type Harness, type HarnessOptions, newSession, newUser, SERVER_NOW, sessionCookie } from '../support/api-harness.js';
export interface LeadsHarness extends CustomersHarness {
  deepakId: string;
  /** Deepak Rao's (staff) session token. */
  deepak: string;
  /** Call an operation as Deepak Rao. */
  asDeepak(op: string, body: unknown, idempotencyKey?: string): ReturnType<Harness['call']>;
}
export async function startLeadsHarness(options: HarnessOptions = {}): Promise<LeadsHarness> {
  const h = await startCustomersHarness(options);
  const deepakId = await newUser(h.pool, h.shop, { name: 'Deepak Rao', role: 'staff', teams: ['sales', 'finance'] });
  const deepak = await newSession(h.pool, h.shop, deepakId);
  return Object.assign(h, {
    deepakId,
    deepak,
    asDeepak: (op: string, body: unknown, idempotencyKey?: string) => h.call(op, body, { session: deepak, idempotencyKey }),
  });
}
/** The refusal a karigar gets for every lead operation. */
export const KARIGAR_REFUSED = { status: 403, body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' } };
export interface StoredLead {
  id: string;
  code: string;
  title: string | null;
  source: string;
  state: string;
  confidence: string;
  arrived_at: Date | null;
  customer_name: string | null;
  phone: string | null;
  customer_id: string | null;
  message: string | null;
  needed_by: Date | null;
  taken_by: string | null;
  taken_at: Date | null;
  note: string | null;
  lost_reason: string | null;
  sla_limit_hours: number | null;
  sla_breached_at: Date | null;
  version: number;
}
export async function leadRow(h: { pool: pg.Pool; shop: TestShop }, code: string): Promise<StoredLead | undefined> {
  const { rows } = await h.pool.query<StoredLead>(
    `select id, code, title, source, state, confidence, arrived_at, customer_name, phone, customer_id, message, needed_by,
            taken_by, taken_at, note, lost_reason, sla_limit_hours, sla_breached_at, version
       from leads where shop_id = $1 and code = $2`,
    [h.shop.shopId, code],
  );
  return rows[0];
}
export async function leadItems(h: { pool: pg.Pool; shop: TestShop }, code: string): Promise<Array<Record<string, unknown>>> {
  const { rows } = await h.pool.query(
    `select i.position, i.name, i.style, i.qty, i.approx_weight_units, i.route_kind
       from lead_items i join leads l on l.shop_id = i.shop_id and l.id = i.lead_id
      where l.shop_id = $1 and l.code = $2 order by i.position`,
    [h.shop.shopId, code],
  );
  return rows;
}
export async function leadCount(h: { pool: pg.Pool; shop: TestShop }): Promise<number> {
  const { rows } = await h.pool.query<{ n: number }>('select count(*)::int as n from leads where shop_id = $1', [h.shop.shopId]);
  return rows[0].n;
}
/** The audit entries about lead `code` (any kind), oldest first. */
export async function leadAudit(h: { pool: pg.Pool; shop: TestShop }, code: string): Promise<Array<Record<string, unknown>>> {
  const { rows } = await h.pool.query(
    `select kind, actor_id, actor_name, actor_role, at, entity_type, entity_id, reason, before_value, after_value
       from audit_entries where shop_id = $1 and entity_id = $2 order by at, id`,
    [h.shop.shopId, code],
  );
  return rows;
}
/** The `lead.alert` outbox rows about lead `code`, oldest first. */
export async function leadAlerts(h: { pool: pg.Pool; shop: TestShop }, code: string): Promise<Array<Record<string, unknown>>> {
  const { rows } = await h.pool.query(
    `select topic, payload, entity_type, entity_id, entity_version, audience, created_at
       from outbox_events where shop_id = $1 and topic = 'lead.alert' and entity_id = $2 order by entity_version, created_at`,
    [h.shop.shopId, code],
  );
  return rows;
}
/** Insert a lead row directly (as an intake would have stored it); returns its uuid. */
export async function addLeadRow(
  h: { pool: pg.Pool; shop: TestShop },
  values: { code: string; state?: string; source?: string; arrivedAt?: Date; takenBy?: string | null; title?: string },
): Promise<string> {
  const { rows } = await h.pool.query<{ id: string }>(
    `insert into leads (shop_id, code, title, source, state, arrived_at, customer_name, phone, taken_by, lost_reason)
     values ($1, $2, $3, $4, $5, $6, 'Test customer', '+91 90000 00001', $7, case when $5 = 'lost' then 'Went elsewhere' end)
     returning id`,
    [
      h.shop.shopId,
      values.code,
      values.title ?? `Lead ${values.code}`,
      values.source ?? 'whatsapp',
      values.state ?? 'opened',
      values.arrivedAt ?? new Date(SERVER_NOW.getTime() - 3600_000),
      values.takenBy ?? null,
    ],
  );
  return rows[0].id;
}
/**
 * A lead made by the real intake (EP-29) in the harness shop: by default a WhatsApp text from
 * Ramesh Sharma's number ("+91 98401 55504") an hour before SERVER_NOW. Returns the lead code.
 */
export async function intakeLead(
  h: { pool: pg.Pool; shop: TestShop },
  over: Partial<InboundMessageInput> & { providerMessageId: string },
): Promise<string> {
  const input: InboundMessageInput = {
    channel: 'whatsapp',
    emailMessageId: null,
    threadId: null,
    senderPhone: '919840155504',
    senderAddress: null,
    senderName: null,
    subject: null,
    receivedAt: new Date(SERVER_NOW.getTime() - 3600_000),
    text: 'Need 2 temple haram, around 80g each',
    fileCodes: [],
    notKeptNotes: [],
    repliedToOutboundCode: null,
    ...over,
  };
  const result = await runInTransaction(h.pool, (tx) => intakeInboundMessage(tx, h.shop, input.receivedAt, input), () => {});
  return result.leadCode;
}
export interface SeededApp {
  pool: pg.Pool;
  shop: TestShop;
  sessions: { rajesh: string; deepak: string; sanjay: string; vijay: string };
  userIds: { rajesh: string; deepak: string; sanjay: string };
  call(op: string, body: unknown, session: string, idempotencyKey?: string): Promise<{ status: number; body: Record<string, unknown> }>;
  logged: unknown[];
  close(): Promise<void>;
}
/** The production app on a temp database seeded at SERVER_NOW (demo now = SERVER_NOW). */
export async function startSeededApp(): Promise<SeededApp> {
  const temp = await createTempDatabase();
  const pool = createPool(temp.url, 10);
  await migrate(pool, new URL('../../migrations/', import.meta.url));
  await seedPrototype(pool, { appEnv: 'development', now: SERVER_NOW });
  const shopId = (await pool.query<{ id: string }>('select id from shops')).rows[0].id;
  const locationId = (await pool.query<{ id: string }>('select id from locations where shop_id = $1', [shopId])).rows[0].id;
  const shop = { shopId, locationId };
  const userId = async (name: string) => {
    const { rows } = await pool.query<{ id: string }>(`update users set status = 'active' where shop_id = $1 and name = $2 returning id`, [
      shopId,
      name,
    ]);
    if (!rows[0]) throw new Error(`No seeded user ${name}`);
    return rows[0].id;
  };
  const userIds = { rajesh: await userId('Rajesh Verma'), deepak: await userId('Deepak Rao'), sanjay: await userId('Sanjay Seth') };
  const vijay = await userId('Vijay Kumar');
  const sessions = {
    rajesh: await newSession(pool, shop, userIds.rajesh),
    deepak: await newSession(pool, shop, userIds.deepak),
    sanjay: await newSession(pool, shop, userIds.sanjay),
    vijay: await newSession(pool, shop, vijay),
  };
  const clock = fixedClock(SERVER_NOW);
  const config = loadConfig({
    APP_ENV: 'development',
    APP_URL: 'http://localhost:3000',
    SESSION_SECRET: 'test-only-session-secret-0123456789abcdef',
    API_PORT: '0',
  });
  const logged: unknown[] = [];
  const app = createApp(config, {
    pool,
    sessions: createSessionResolver({ pool, clock, idleMinutes: config.sessionIdleMinutes }),
    clock,
    log: (message, err) => logged.push({ message, err }),
  });
  // Bound to 127.0.0.1, the address called below: on all interfaces another process can hold the
  // same port on 127.0.0.1 and answer instead.
  const server: Server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    pool,
    shop,
    sessions,
    userIds,
    logged,
    async call(op, body, session, idempotencyKey) {
      const headers: Record<string, string> = { 'content-type': 'application/json', cookie: sessionCookie(session) };
      if (idempotencyKey !== undefined) headers['idempotency-key'] = idempotencyKey;
      const res = await fetch(`${base}/api/ops/${op}`, { method: 'POST', headers, body: JSON.stringify(body) });
      return { status: res.status, body: (await res.json()) as Record<string, unknown> };
    },
    async close() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await pool.end();
      await temp.drop();
    },
  };
}
