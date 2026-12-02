/**
 * Shared set-up for the EP-33 wishes tests: the customers harness (Sanjay Seth the owner, Rajesh
 * Verma the staff member, Vijay Kumar a karigar) on a clock the test moves, starting at 08:30 on
 * 14 March 2026 in the shop; customers with a birthday or anniversary, WhatsApp consent and pieces
 * taken home; the wish templates approved with Meta; the EP-12 sender numbers in wish slots; and
 * the wish-send job run through the scheduler with a FakeWhatsAppProvider (never the Meta API).
 */
import { whatsappSendAt, wishMetaBody } from '@goldsmith/shared';
import { makeScheduler } from '../jobs/job-test-helpers.js';
import type { JobDefinition } from '../../src/jobs/job-definition.js';
import type { OutboundDeps } from '../../src/whatsapp/outbound.js';
import { wishSendJob } from '../../src/wishes/wish-send-job.js';
import { addCustomer, addHistory, type CustomersHarness, startCustomersHarness } from '../customers/customer-test-helpers.js';
import type { HarnessOptions } from '../support/api-harness.js';
import { type MutableClock, mutableClock } from '../support/test-clock.js';
import type { FakeWhatsAppProvider } from '../whatsapp/fake-provider.js';
import { addSenders, addTemplate, DEFAULT_SENDER_REF } from '../whatsapp/whatsapp-test-helpers.js';
/** 08:30 on 14 March 2026 in Asia/Kolkata. */
export const MORNING = '2026-03-14T03:00:00.000Z';
/** 09:00 on 14 March 2026 in Asia/Kolkata. */
export const NINE = '2026-03-14T03:30:00.000Z';
export const BIRTHDAY_TEXT =
  'Happy birthday {name}! Warm wishes from all of us at Jai Gulab Dev. Do visit — we would love to show you something special.';
export const ANNIVERSARY_TEXT =
  'Happy anniversary {name}! Warm wishes from all of us at Jai Gulab Dev. Do visit, we would love to show you something special.';
export interface WishesHarness extends CustomersHarness {
  clock: MutableClock;
}
export async function startWishesHarness(options: HarnessOptions = {}): Promise<WishesHarness> {
  const clock = mutableClock(new Date(MORNING));
  const h = await startCustomersHarness({ clock, ...options });
  return Object.assign(h, { clock });
}
export interface WishCustomer {
  name: string;
  phone: string;
  group?: string;
  dob?: string;
  anniversary?: string;
  optedIn: boolean;
  status?: 'active' | 'erased';
  /** Pieces taken home, oldest first. */
  pieces?: string[];
}
/** Insert a customer, an opt_in ledger entry when opted in, and their pieces. */
export async function addWishCustomer(h: WishesHarness, c: WishCustomer): Promise<{ id: string; code: string }> {
  const added = await addCustomer(h, {
    name: c.name,
    phone: c.phone,
    group: c.group,
    dob: c.dob ?? null,
    anniversary: c.anniversary ?? null,
    optedIn: c.optedIn,
    status: c.status,
  });
  if (c.optedIn) {
    await h.pool.query(
      `insert into consent_events (shop_id, customer_id, kind, source, at) values ($1, $2, 'opt_in', 'counter', '2026-01-01T00:00:00Z')`,
      [h.shop.shopId, added.id],
    );
  }
  if (c.pieces?.length) {
    await addHistory(
      h,
      added.id,
      c.pieces.map((name, i) => ({ tag: `TAG-${added.code}-${i}`, name, units: 100_000, on: `2025-0${i + 1}-10` })),
    );
  }
  return added;
}
/** The people of the stories. */
export const PRIYA: WishCustomer = {
  name: 'Priya Malhotra',
  phone: '+91 98410 11111',
  group: 'VIP Bridal',
  dob: '1992-03-14',
  optedIn: true,
  pieces: ['Polki kada'],
};
export const ARJUN_KAVYA: WishCustomer = {
  name: 'Arjun & Kavya',
  phone: '+91 98410 22222',
  group: 'High net worth',
  anniversary: '2015-03-15',
  optedIn: true,
  pieces: ['Temple necklace', 'Jhumkas', 'Bangles', 'Solitaire ring'],
};
export const RAVI: WishCustomer = { name: 'Ravi Shankar', phone: '+91 98410 33300', group: 'Regular', dob: '1988-03-14', optedIn: false };
/**
 * Store the wish templates' WhatsApp rows (the seeded version-1 texts with {{1}} for the name) as
 * approved, and teach the fake their bodies.
 */
export async function approveWishTemplates(
  h: WishesHarness,
  fake: FakeWhatsAppProvider,
  status: 'approved' | 'pending' = 'approved',
): Promise<void> {
  await addTemplate(h.pool, h.shop, { name: 'wish_birthday', purpose: 'wish', body: wishMetaBody(BIRTHDAY_TEXT), status }, fake);
  await addTemplate(h.pool, h.shop, { name: 'wish_anniversary', purpose: 'wish', body: wishMetaBody(ANNIVERSARY_TEXT), status }, fake);
}
export interface SlotFixture {
  /** The EP-12 display name: JGD Main (pn-1001, the EP-12 default) or JGD Desk (pn-1002). */
  identity: string;
  displayName: string;
  active?: boolean;
  isDefault?: boolean;
}
/** Add the EP-12 sender numbers and put them in wish slots 1 and 2 (directly, as FEAT-003's operation would). */
export async function setSlots(h: WishesHarness, slots: { 1?: SlotFixture; 2?: SlotFixture }): Promise<void> {
  await addSenders(h.pool, h.shop);
  await h.pool.query(
    `update whatsapp_sender_identities set wish_sender_slot = null, wish_default = false, wish_display_name = null where shop_id = $1`,
    [h.shop.shopId],
  );
  for (const slot of [1, 2] as const) {
    const s = slots[slot];
    if (!s) continue;
    await h.pool.query(
      `update whatsapp_sender_identities set wish_sender_slot = $3, wish_display_name = $4, active = $5, wish_default = $6
        where shop_id = $1 and display_name = $2`,
      [h.shop.shopId, s.identity, slot, s.displayName, s.active ?? true, s.isDefault ?? false],
    );
  }
}
/** Slot 1 is Sanjay on JGD Desk (pn-1002, the default slot); slot 2 is Rajesh on JGD Main (pn-1001). */
export const SANJAY_SLOT: SlotFixture = { identity: 'JGD Desk', displayName: 'Sanjay (Owner)', isDefault: true };
export const RAJESH_SLOT: SlotFixture = { identity: 'JGD Main', displayName: 'Rajesh Verma' };
export const SANJAY_REF = 'pn-1002';
export function outboundDeps(h: WishesHarness, fake: FakeWhatsAppProvider): OutboundDeps {
  return { pool: h.pool, provider: fake, clock: h.clock, defaultSenderRef: DEFAULT_SENDER_REF, log: () => {} };
}
/**
 * One scheduler tick over the wish jobs (wish-send, plus any given). Inside the WhatsApp quiet
 * hours the clock first moves to their end, when a queued wish is due (a send at 08:30 goes at
 * 09:00); the quiet-hours tests in send-wishes.test.ts call the scheduler directly.
 */
export function runWishJobs(h: WishesHarness, deps: OutboundDeps, extra: readonly JobDefinition[] = []): Promise<number> {
  const due = whatsappSendAt(h.clock.now().getTime());
  if (due > h.clock.now().getTime()) h.clock.set(new Date(due));
  return makeScheduler(h.pool, h.clock, h.shop, [...extra, wishSendJob({ outbound: deps, log: () => {} })]).tick();
}
export interface WishRow {
  code: string;
  customer_code: string;
  kind: string;
  occasion_year: number;
  delivery_status: string;
  sent_by_user_id: string | null;
  sender_slot: number | null;
  template_version: number | null;
  provider_message_id: string | null;
  failure_reason: string | null;
  sent_at: Date | null;
}
export async function wishRows(h: WishesHarness): Promise<WishRow[]> {
  const { rows } = await h.pool.query<WishRow>(
    `select w.code, c.code as customer_code, w.kind, w.occasion_year, w.delivery_status, w.sent_by_user_id,
            s.wish_sender_slot as sender_slot, w.template_version, w.provider_message_id, w.failure_reason, w.sent_at
       from wishes w
       join customers c on c.shop_id = w.shop_id and c.id = w.customer_id
       left join whatsapp_sender_identities s on s.shop_id = w.shop_id and s.id = w.sender_identity_id
      where w.shop_id = $1 order by w.code`,
    [h.shop.shopId],
  );
  return rows;
}
/** The wish_sent audit entries, oldest first. */
export async function wishAudit(h: WishesHarness): Promise<Array<Record<string, unknown>>> {
  const { rows } = await h.pool.query(
    `select id, actor_id, actor_name, actor_role, kind, entity_type, entity_id, summary, before_value, after_value
       from audit_entries where shop_id = $1 and kind = 'wish_sent' order by at, entity_id`,
    [h.shop.shopId],
  );
  return rows;
}
