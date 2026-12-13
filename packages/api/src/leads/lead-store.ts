/**
 * Reads, writes and labels shared by the lead operations (EP-28). Lead ids cross the API as codes
 * ("LD-2026-214"); uuids stay inside the server. Every query is scoped by the shop.
 *
 * `insertLead` is the one way a lead is stored: Create Lead uses it for a counter lead, and the
 * automatic intakes (EP-12 WhatsApp, EP-29 email PO) call it with their own source and state
 * (FU-EP28-04). It writes the lead and its lines and sets the SLA timer in the caller's
 * transaction; the caller writes its audit entry and live event.
 */
import {
  ago,
  type LeadConfidence,
  type LeadSla,
  type LeadSlaSettings,
  type LeadSource,
  type LeadState,
  leadCodeYear,
  leadSla,
  MIN,
} from '@goldsmith/shared';
import type pg from 'pg';
import { nextCode } from '../db/codes.js';
import { insertScoped, type ShopContext } from '../db/shop-context.js';
import { scheduleLeadSlaTimer } from '../jobs/handlers/lead-sla.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import { readShopSettings } from '../settings/settings-store.js';
type Queryable = pg.Pool | pg.PoolClient;
export interface LeadItemDraft {
  name: string;
  style: string | null;
  qty: number;
  /** Integer units of 0.0001 g, or null. */
  approxWeightUnits: number | null;
}
export interface LeadDraft {
  source: LeadSource;
  state: LeadState;
  confidence: LeadConfidence;
  title: string;
  arrivedAt: Date;
  customerName: string | null;
  phone: string | null;
  /** customers.id (uuid) of the customer the server matched, or null. */
  customerId: string | null;
  message: string | null;
  neededBy: Date | null;
  /** users.id of the person who took the lead, or null. */
  takenBy: string | null;
  note: string | null;
  /** The SLA limit in force when the lead arrived; null leaves it to the setting. */
  slaLimitHours: number | null;
  items: readonly LeadItemDraft[];
  /** broadcasts.id (uuid) of the broadcast a WhatsApp reply answers (EP-29-S11). */
  broadcastId?: string | null;
  /** showcases.id (uuid) of the showcase a WhatsApp reply answers (EP-34-S9). */
  showcaseId?: string | null;
}
export interface InsertedLead {
  id: string;
  code: string;
  version: number;
}
/** Store a lead and its lines with the next LD-<Asia/Kolkata year>-NNN code, and set its SLA timer. */
export async function insertLead(tx: Tx, shop: ShopContext, draft: LeadDraft): Promise<InsertedLead> {
  const code = await nextCode(tx.client, shop, { table: 'leads', prefix: `LD-${leadCodeYear(draft.arrivedAt.getTime())}` });
  const lead = await insertScoped<{ id: string; version: number }>(tx.client, shop, 'leads', {
    code,
    title: draft.title,
    source: draft.source,
    state: draft.state,
    confidence: draft.confidence,
    arrived_at: draft.arrivedAt,
    customer_name: draft.customerName,
    phone: draft.phone,
    customer_id: draft.customerId,
    message: draft.message,
    needed_by: draft.neededBy,
    taken_by: draft.takenBy,
    note: draft.note,
    sla_limit_hours: draft.slaLimitHours,
    broadcast_id: draft.broadcastId ?? null,
    showcase_id: draft.showcaseId ?? null,
  });
  for (const [position, item] of draft.items.entries()) {
    await insertScoped(tx.client, shop, 'lead_items', {
      lead_id: lead.id,
      position,
      name: item.name,
      style: item.style,
      qty: item.qty,
      approx_weight_units: item.approxWeightUnits,
    });
  }
  await scheduleLeadSlaTimer(tx.client, shop, lead.id, draft.arrivedAt);
  return { id: lead.id, code, version: lead.version };
}
/** The columns every lead read selects (alias l for leads, u for the taker). */
export const LEAD_COLUMNS = `l.id, l.code, l.title, l.source, l.state, l.confidence, l.arrived_at, l.taken_at, l.version,
  l.customer_name, l.taken_by, u.name as taken_by_name`;
export interface LeadRow {
  id: string;
  code: string;
  title: string | null;
  source: LeadSource;
  state: LeadState;
  confidence: LeadConfidence;
  arrived_at: Date | null;
  taken_at: Date | null;
  version: number;
  customer_name: string | null;
  /** users.id of the taker. */
  taken_by: string | null;
  taken_by_name: string | null;
}
/** The shop's SLA setting, as leadSla takes it. */
export async function leadSlaSettings(client: Queryable, shop: ShopContext): Promise<LeadSlaSettings> {
  const { settings, leadSlaCounting } = await readShopSettings(client, shop);
  return { leadSlaHours: settings.leadSlaHours, leadSlaCounting };
}
/** "just now" under a minute, else "40 min ago", "9 h ago", "3 days ago". */
const agoLabel = (at: number, now: number): string => (now - at < MIN ? 'just now' : ago(at, now));
const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? name;
/**
 * The row's age as the inbox shows it: "taken 40 min ago by Rajesh" once someone started working
 * the lead, and for a counter lead from its arrival (its creator took it there); otherwise
 * "arrived 11 h ago".
 */
export function ageLabel(row: LeadRow, now: Date): string {
  const takenFrom = row.taken_at ?? (row.source === 'counter' ? row.arrived_at : null);
  if (row.taken_by_name !== null && takenFrom !== null) {
    return `taken ${agoLabel(takenFrom.getTime(), now.getTime())} by ${firstName(row.taken_by_name)}`;
  }
  if (row.arrived_at === null) return 'arrival time not recorded';
  return `arrived ${agoLabel(row.arrived_at.getTime(), now.getTime())}`;
}
/** The inbox row of the lead contract. */
export function toLeadRow(row: LeadRow, now: Date, settings: LeadSlaSettings) {
  const sla: LeadSla | null = row.arrived_at === null ? null : leadSla({ arrivedAt: row.arrived_at.getTime(), state: row.state }, now.getTime(), settings);
  return {
    leadId: row.code,
    title: row.title ?? row.customer_name ?? row.code,
    source: row.source,
    state: row.state,
    confidence: row.confidence,
    arrivedAt: row.arrived_at?.toISOString() ?? null,
    takenByName: row.taken_by_name,
    takenAt: row.taken_at?.toISOString() ?? null,
    ageLabel: ageLabel(row, now),
    sla: sla === null ? null : { phase: sla.phase, leftH: sla.leftH, dueAt: new Date(sla.dueAt).toISOString(), label: sla.label },
    version: row.version,
  };
}
/** The lead with this code in the shop, optionally locked; a miss or another shop's is not_found. */
export async function loadLead(client: Queryable, shop: ShopContext, code: string, lock = false): Promise<LeadRow> {
  // Lock first, then read: a join read under the lock wait would keep the taker it saw before.
  if (lock) await client.query('select 1 from leads where shop_id = $1 and code = $2 for update', [shop.shopId, code]);
  const { rows } = await client.query<LeadRow>(
    `select ${LEAD_COLUMNS} from leads l
       left join users u on u.shop_id = l.shop_id and u.id = l.taken_by
      where l.shop_id = $1 and l.code = $2`,
    [shop.shopId, code],
  );
  if (!rows[0]) throw new NotFoundError('Lead', code);
  return rows[0];
}

/** What a lead's lines are routed to, and how many lines have sold at least their quantity (EP-30, sold from stock). */
export interface LeadRouteFacts {
  lines: number;
  routed: number;
  stockLines: number;
  makeLines: number;
  /** Stock lines whose pieces sold through a stock-out made for this lead reach the line's quantity (null counts 1). */
  soldLines: number;
}

export async function leadRouteFacts(client: Queryable, shop: ShopContext, leadId: string): Promise<LeadRouteFacts> {
  const { rows } = await client.query<{ route_kind: 'stock' | 'make' | null; qty: number | null; sold: number }>(
    `select i.route_kind, i.qty,
            (select count(*)::int
               from lead_item_pieces lp
               join stock_out_pieces sp on sp.shop_id = lp.shop_id and sp.piece_id = lp.piece_id
               join stock_outs so on so.shop_id = sp.shop_id and so.id = sp.stock_out_id
              where lp.shop_id = i.shop_id and lp.lead_item_id = i.id and so.lead_id = i.lead_id) as sold
       from lead_items i where i.shop_id = $1 and i.lead_id = $2`,
    [shop.shopId, leadId],
  );
  return {
    lines: rows.length,
    routed: rows.filter((r) => r.route_kind !== null).length,
    stockLines: rows.filter((r) => r.route_kind === 'stock').length,
    makeLines: rows.filter((r) => r.route_kind === 'make').length,
    soldLines: rows.filter((r) => r.route_kind === 'stock' && r.sold >= (r.qty ?? 1)).length,
  };
}
