/**
 * Shared set-up for the EP-34 broadcast tests: the customers harness (Sanjay Seth the owner,
 * Rajesh Verma the staff member, Vijay Kumar a karigar), customers with a group and consent,
 * in-stock pieces, and the broadcast Meta templates stored as approved or pending. Nothing here
 * calls Meta: the fake provider only learns the template bodies.
 */
import { randomUUID } from 'node:crypto';
import type { Harness } from '../support/api-harness.js';
import { addCustomer, type CustomersHarness, startCustomersHarness } from '../customers/customer-test-helpers.js';
import { addStoredFile } from '../db/db-test-helpers.js';
import { addSenders, addTemplate, DEFAULT_SENDER_REF } from '../whatsapp/whatsapp-test-helpers.js';
import { broadcastScheduleJob } from '../../src/broadcast/broadcast-schedule-job.js';
import { broadcastSendJob } from '../../src/broadcast/broadcast-send-job.js';
import { deriveShowcaseToken, showcaseLinkKey } from '../../src/broadcast/showcase-link-token.js';
import { showcaseSendJob } from '../../src/broadcast/showcase-send-job.js';
import type { JobDefinition } from '../../src/jobs/job-definition.js';
import type { OutboundDeps } from '../../src/whatsapp/outbound.js';
import { makeScheduler } from '../jobs/job-test-helpers.js';
import { type MutableClock, mutableClock } from '../support/test-clock.js';
import { FakeWhatsAppProvider } from '../whatsapp/fake-provider.js';

export type BroadcastHarness = CustomersHarness;
export const startBroadcastHarness = (): Promise<BroadcastHarness> => startCustomersHarness();

export const NEW_TEXT = 'Namaste {name}, new pieces have just arrived at Jai Gulab Dev. Come and see them whenever you are free.';
export const FESTIVE_TEXT =
  'Namaste {name}, our Deepavali bridal collection is now in the showroom. A few antique Kundan pieces this year. Come and see them whenever you are free.';

/** Add `optedIn` opted-in and `notOptedIn` not opted-in active customers of a group, in one statement. */
export async function addGroup(
  h: Harness,
  group: string,
  counts: { optedIn: number; notOptedIn: number },
  status: 'active' | 'erased' = 'active',
): Promise<void> {
  const prefix = `${group.slice(0, 2).toUpperCase()}${randomUUID().slice(0, 4)}`;
  await h.pool.query(
    `insert into customers (shop_id, code, name, phone, customer_group, opted_in, status)
     select $1, $2 || '-' || n, 'Customer ' || n, '+91 8' || lpad((abs(hashtext($2 || n))::bigint % 1000000000)::text, 9, '0'),
            $3, n <= $4, $5
       from generate_series(1, $6::int) as n`,
    [h.shop.shopId, prefix, group, counts.optedIn, status, counts.optedIn + counts.notOptedIn],
  );
}

export const addNamed = (h: Harness, name: string, group: string, optedIn: boolean, code?: string) =>
  addCustomer(h, { name, phone: `+91 9${Math.floor(Math.random() * 1e9).toString().padStart(9, '0')}`, group, optedIn, code });

export interface PieceFixture {
  tag: string;
  name?: string;
  status?: 'in_stock' | 'stopped' | 'billed' | 'scrapped' | 'draft' | 'with_owner';
  grossUnits?: number;
  stoneUnits?: number;
  purity?: string;
  style?: string;
  collection?: string;
  inStockAt?: string;
  photo?: boolean;
}

/** Insert a piece (in stock, 48.65 g gross and 7.06 g stone by default); returns its id. */
export async function addStockPiece(h: Harness, p: PieceFixture): Promise<string> {
  const { rows } = await h.pool.query<{ id: string }>(
    `insert into pieces (shop_id, location_id, tag_no, name, purity, style, collection, gross_units, stone_units, status, prev_status, in_stock_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning id`,
    [
      h.shop.shopId,
      h.shop.locationId,
      p.tag,
      p.name ?? `Piece ${p.tag}`,
      p.purity ?? '22K',
      p.style ?? null,
      p.collection ?? null,
      p.grossUnits ?? 486500,
      p.stoneUnits ?? 70600,
      p.status ?? 'in_stock',
      p.status === 'stopped' ? 'in_stock' : null,
      p.inStockAt ?? '2026-11-01T05:00:00Z',
    ],
  );
  if (p.photo) {
    const fileId = await addStoredFile(h.pool, h.shop, `FILE-2026-${p.tag.replace(/\D/g, '').padStart(5, '0')}`);
    await h.pool.query(
      `insert into attachments (shop_id, code, file_id, owner_type, piece_id, role, position, attached_by_name, attached_at)
       values ($1, $2, $3, 'piece', $4, 'photo', 1, 'Test', now())`,
      [h.shop.shopId, `AT-${p.tag}`, fileId, rows[0].id],
    );
  }
  return rows[0].id;
}

/** Store the broadcast Meta templates (the plain and the pieces variant of festive and new) with a status. */
export async function storeBroadcastTemplates(
  h: Harness,
  status: 'approved' | 'pending' | 'rejected',
  fake?: FakeWhatsAppProvider,
  only: readonly string[] = ['festive', 'new'],
): Promise<void> {
  for (const code of only) {
    const text = code === 'festive' ? FESTIVE_TEXT : NEW_TEXT;
    const body = text.replace('{name}', '{{1}}');
    await addTemplate(h.pool, h.shop, { name: `broadcast_${code}`, purpose: 'broadcast', body, status }, fake);
    await addTemplate(
      h.pool,
      h.shop,
      { name: `broadcast_${code}_pieces`, purpose: 'broadcast', body: `${body}\nSee the pieces: {{2}}`, status, secretVariables: [2] },
      fake,
    );
  }
}

export const SHOWCASE_TEXT = 'Namaste {name}, here are a few pieces we thought you would like to see. Come and see them at the showroom.';
/** Store the catalogue (showcase) Meta template with the link as secret variable 2, with a status. */
export async function storeShowcaseTemplate(h: Harness, status: 'approved' | 'pending' | 'rejected', fake?: FakeWhatsAppProvider): Promise<void> {
  const body = `${SHOWCASE_TEXT.replace('{name}', '{{1}}')}\nSee the pieces: {{2}}`;
  await addTemplate(h.pool, h.shop, { name: 'broadcast_showcase_pieces', purpose: 'broadcast', body, status, secretVariables: [2] }, fake);
}
/** Every row a broadcast call may have written, counted: used to prove a read writes nothing. */
export async function writeCounts(h: Harness): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const table of ['broadcasts', 'broadcast_pieces', 'broadcast_recipients', 'showcases', 'showcase_pieces', 'audit_entries', 'whatsapp_outbound_messages', 'pending_jobs']) {
    const { rows } = await h.pool.query<{ n: number }>(`select count(*)::int as n from ${table} where shop_id = $1`, [h.shop.shopId]);
    out[table] = rows[0].n;
  }
  return out;
}
/** 11:30 on 14 March 2026 in the shop (06:00 UTC): inside the hours a broadcast may go. */
export const MIDDAY = '2026-03-14T06:00:00.000Z';
/** 08:30 on 14 March 2026 in the shop: quiet hours, a send is held to 09:00. */
export const EARLY = '2026-03-14T03:00:00.000Z';
/** 21:00 on 14 March 2026 in the shop: a send is refused. */
export const NIGHT = '2026-03-14T15:30:00.000Z';
export const TEST_SESSION_SECRET = 'test-only-session-secret-0123456789abcdef';
export const TEST_APP_URL = 'http://localhost:3000';

export interface BroadcastClockHarness extends BroadcastHarness {
  clock: MutableClock;
  fake: FakeWhatsAppProvider;
}

/** The broadcast harness on a clock the test moves, with the EP-12 senders and a fake provider (never Meta). */
export async function startBroadcastClockHarness(start: string = MIDDAY): Promise<BroadcastClockHarness> {
  const clock = mutableClock(new Date(start));
  const fake = new FakeWhatsAppProvider();
  const h = await startCustomersHarness({ clock });
  await addSenders(h.pool, h.shop);
  return Object.assign(h, { clock, fake });
}

export function outboundDeps(h: BroadcastClockHarness): OutboundDeps {
  return { pool: h.pool, provider: h.fake, clock: h.clock, defaultSenderRef: DEFAULT_SENDER_REF, log: () => {} };
}

/** The broadcast jobs as src/index.ts registers them, over the harness's fake provider. */
export function broadcastJobs(h: BroadcastClockHarness, outbound: OutboundDeps | undefined = outboundDeps(h)): JobDefinition[] {
  const link = { key: showcaseLinkKey(TEST_SESSION_SECRET), appUrl: TEST_APP_URL };
  return [
    broadcastScheduleJob({ link, log: () => {} }),
    broadcastSendJob({ outbound, linkKey: link.key, appUrl: link.appUrl, log: () => {} }),
    showcaseSendJob({ outbound, linkKey: link.key, appUrl: link.appUrl, log: () => {} }),
  ];
}

/** Run the scheduler until nothing more is due at the clock's time; returns how many runs there were. */
export async function runBroadcastJobs(h: BroadcastClockHarness, jobs: readonly JobDefinition[] = broadcastJobs(h)): Promise<number> {
  const scheduler = makeScheduler(h.pool, h.clock, h.shop, jobs);
  let total = 0;
  for (let i = 0; i < 20; i++) {
    const n = await scheduler.tick();
    if (n === 0) break;
    total += n;
  }
  return total;
}

/** An opt_in ledger entry for every customer of the shop whose consent copy is on, so consentAtSend allows them. */
export async function ledgerForOptedIn(h: Harness): Promise<void> {
  await h.pool.query(
    `insert into consent_events (shop_id, customer_id, kind, source, at)
     select shop_id, id, 'opt_in', 'counter', '2026-01-01T00:00:00Z' from customers where shop_id = $1 and opted_in`,
    [h.shop.shopId],
  );
}

/** One customer's opt-out arriving now: the ledger entry and the consent copy, as an opt-out reply writes them. */
export async function optOut(h: BroadcastClockHarness, customerId: string, at: Date = h.clock.now()): Promise<void> {
  await h.pool.query(`insert into consent_events (shop_id, customer_id, kind, source, at) values ($1, $2, 'opt_out', 'whatsapp_reply', $3)`, [
    h.shop.shopId,
    customerId,
    at,
  ]);
  await h.pool.query('update customers set opted_in = false where shop_id = $1 and id = $2', [h.shop.shopId, customerId]);
}

export interface RecipientView {
  customer_code: string;
  send_status: string;
  skip_reason: string | null;
  provider_message_id: string | null;
  replied_at: Date | null;
  lead_id: string | null;
}

/** The recipient rows of a broadcast by its code, by customer code. */
export async function recipientsOf(h: Harness, code: string): Promise<RecipientView[]> {
  const { rows } = await h.pool.query<RecipientView>(
    `select c.code as customer_code, r.send_status, r.skip_reason, r.provider_message_id, r.replied_at, r.lead_id
       from broadcast_recipients r
       join broadcasts b on b.shop_id = r.shop_id and b.id = r.broadcast_id
       join customers c on c.shop_id = r.shop_id and c.id = r.customer_id
      where r.shop_id = $1 and b.code = $2 order by c.code`,
    [h.shop.shopId, code],
  );
  return rows;
}

export interface BroadcastView {
  status: string;
  version: number;
  recipient_count: number | null;
  skipped_count: number | null;
  scheduled_for: Date | null;
  sent_at: Date | null;
  showcase_id: string | null;
}

export async function broadcastOf(h: Harness, code: string): Promise<BroadcastView> {
  const { rows } = await h.pool.query<BroadcastView>(
    `select status, version, recipient_count, skipped_count, scheduled_for, sent_at, showcase_id from broadcasts where shop_id = $1 and code = $2`,
    [h.shop.shopId, code],
  );
  return rows[0];
}

/** The broadcast_sent and broadcast_scheduled audit entries of the shop, oldest first. */
export async function broadcastAudit(h: Harness, kind: 'broadcast_sent' | 'broadcast_scheduled'): Promise<Array<Record<string, unknown>>> {
  const { rows } = await h.pool.query(
    `select actor_id, actor_name, actor_role, kind, entity_type, entity_id, summary, before_value, after_value
       from audit_entries where shop_id = $1 and kind = $2 order by at, id`,
    [h.shop.shopId, kind],
  );
  return rows;
}
/** The raw token of a showcase's current link, derived as the server derives it (never stored). */
export async function derivedToken(h: Harness, showcaseCode: string): Promise<string> {
  const { rows } = await h.pool.query<{ id: string; link_seq: number }>('select id, link_seq from showcases where shop_id = $1 and code = $2', [
    h.shop.shopId,
    showcaseCode,
  ]);
  return deriveShowcaseToken(showcaseLinkKey(TEST_SESSION_SECRET), rows[0].id, rows[0].link_seq);
}
/** The token in a link address: the part after `#t=`. */
export const tokenOfUrl = (url: string): string => url.slice(url.indexOf('#t=') + 3);
/** POST /api/showcase/read; the status, the body and its text. */
export async function readPublic(h: Harness, token: unknown): Promise<{ status: number; body: Record<string, unknown>; text: string; headers: Headers }> {
  const res = await fetch(`${h.base}/api/showcase/read`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  const text = await res.text();
  return { status: res.status, body: JSON.parse(text) as Record<string, unknown>, text, headers: res.headers };
}
/** Keep every session of the shop open for 12 hours from the test clock (a test that moves it by days would otherwise be signed out). */
export async function keepSignedIn(h: BroadcastClockHarness): Promise<void> {
  await h.pool.query('update sessions set expires_at = $2 where shop_id = $1 and ended_at is null', [
    h.shop.shopId,
    new Date(h.clock.now().getTime() + 12 * 3600_000),
  ]);
}
