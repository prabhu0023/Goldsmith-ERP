/**
 * The alert store (EP-37-S5, S6, S10): the ops_alerts table. Internal functions only, used by the
 * alert route and the outside-app CLI (alerts:list, alerts:ack). No contract operation reaches
 * them, so a shop session cannot list or acknowledge an alert (S10 AC5).
 *
 *   - recordAlert groups: an open or acknowledged alert with the same group key whose group window
 *     is still ahead gets count + 1 and a new last time, and is not sent again (S5 AC3, S6 AC4);
 *     otherwise a new alert is inserted. Grouping with an acknowledged alert keeps the
 *     acknowledgement (S10): a condition ops:watch still sees is not raised again until its window ends. An advisory lock per group key keeps two raisers from both inserting.
 *   - acknowledgeAlert is one-way, open to acknowledged; a second acknowledge is refused and the
 *     first kept (S10 AC2, AC3).
 *   - alertsDueForResend: open high-severity alerts last sent more than N minutes ago (S10 AC4).
 */
import type { AlertKind, AlertSeverity } from '@goldsmith/shared';
import type pg from 'pg';
import { nextCode } from '../../db/codes.js';
import type { ShopContext } from '../../db/shop-context.js';

type Queryable = pg.Pool | pg.PoolClient;

export type AlertStatus = 'open' | 'acknowledged' | 'resolved';

export interface AlertInput {
  /** The shop the alert belongs to; unset = the installation's shop. */
  shopId?: string;
  kind: AlertKind;
  /** One line, e.g. "edit token send failed". */
  subject: string;
  severity: AlertSeverity;
  message: string;
  errorCode?: string | null;
  /** The record the alert is about: a notification or run code, a target. */
  ref?: string | null;
  /** Repeats with the same key inside the window add to the count. */
  groupKey: string;
  /** End of the grouping window; unset = now + the route's group minutes. */
  groupUntil?: Date;
  /** When the problem began, if before now (an uptime outage's first failed check). */
  firstAt?: Date;
  /** Also give the shop's owner an in-app notice (a failed edit-token send, missed wishes). */
  notifyOwner?: boolean;
}

export interface Alert {
  code: string;
  kind: string;
  subject: string;
  severity: AlertSeverity;
  message: string;
  errorCode: string | null;
  ref: string | null;
  count: number;
  groupKey: string;
  groupUntil: Date;
  firstAt: Date;
  lastAt: Date;
  status: AlertStatus;
  acknowledgedBy: string | null;
  acknowledgedAt: Date | null;
  resolvedAt: Date | null;
  lastSentAt: Date | null;
  sendCount: number;
}

interface AlertRow {
  code: string;
  kind: string;
  subject: string;
  severity: AlertSeverity;
  message: string;
  error_code: string | null;
  ref: string | null;
  count: number;
  group_key: string;
  group_until: Date;
  first_at: Date;
  last_at: Date;
  status: AlertStatus;
  acknowledged_by: string | null;
  acknowledged_at: Date | null;
  resolved_at: Date | null;
  last_sent_at: Date | null;
  send_count: number;
}

const COLUMNS = `code, kind, subject, severity, message, error_code, ref, count, group_key, group_until, first_at, last_at,
  status, acknowledged_by, acknowledged_at, resolved_at, last_sent_at, send_count`;

const toAlert = (r: AlertRow): Alert => ({
  code: r.code,
  kind: r.kind,
  subject: r.subject,
  severity: r.severity,
  message: r.message,
  errorCode: r.error_code,
  ref: r.ref,
  count: r.count,
  groupKey: r.group_key,
  groupUntil: r.group_until,
  firstAt: r.first_at,
  lastAt: r.last_at,
  status: r.status,
  acknowledgedBy: r.acknowledged_by,
  acknowledgedAt: r.acknowledged_at,
  resolvedAt: r.resolved_at,
  lastSentAt: r.last_sent_at,
  sendCount: r.send_count,
});

export interface RecordedAlert {
  alert: Alert;
  /** False when the alert joined an open one of its group. */
  created: boolean;
}

/** Record an alert in the caller's transaction, grouped with an open one of the same key. */
export async function recordAlert(
  client: pg.PoolClient,
  shop: ShopContext,
  input: AlertInput & { groupUntil: Date },
  now: Date,
): Promise<RecordedAlert> {
  await client.query('select pg_advisory_xact_lock(hashtext($1 || $2))', [shop.shopId, input.groupKey]);
  const grouped = await client.query<AlertRow>(
    `update ops_alerts set count = count + 1, last_at = greatest(last_at, $3)
      where id = (select id from ops_alerts
                   where shop_id = $1 and group_key = $2 and status in ('open', 'acknowledged') and group_until > $3
                   order by last_at desc limit 1)
      returning ${COLUMNS}`,
    [shop.shopId, input.groupKey, now],
  );
  if (grouped.rows[0]) return { alert: toAlert(grouped.rows[0]), created: false };
  const code = await nextCode(client, shop, { table: 'ops_alerts', prefix: `AL-${now.getUTCFullYear()}`, pad: 5 });
  const { rows } = await client.query<AlertRow>(
    `insert into ops_alerts (shop_id, code, kind, subject, severity, message, error_code, ref, group_key, group_until, first_at, last_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     returning ${COLUMNS}`,
    [
      shop.shopId,
      code,
      input.kind,
      input.subject,
      input.severity,
      input.message,
      input.errorCode ?? null,
      input.ref ?? null,
      input.groupKey,
      input.groupUntil,
      input.firstAt && input.firstAt < now ? input.firstAt : now,
      now,
    ],
  );
  return { alert: toAlert(rows[0]), created: true };
}

/** Open alerts (or every alert with `all`), newest first. */
export async function listAlerts(
  client: Queryable,
  shop: Pick<ShopContext, 'shopId'>,
  options: { all?: boolean; limit?: number } = {},
): Promise<Alert[]> {
  const { rows } = await client.query<AlertRow>(
    `select ${COLUMNS} from ops_alerts
      where shop_id = $1 and ($2 or status = 'open')
      order by last_at desc, code desc
      limit $3`,
    [shop.shopId, options.all === true, options.limit ?? 50],
  );
  return rows.map(toAlert);
}

export async function findAlert(client: Queryable, shop: Pick<ShopContext, 'shopId'>, code: string): Promise<Alert | null> {
  const { rows } = await client.query<AlertRow>(`select ${COLUMNS} from ops_alerts where shop_id = $1 and code = $2`, [shop.shopId, code]);
  return rows[0] ? toAlert(rows[0]) : null;
}

export type AcknowledgeResult =
  | { result: 'acknowledged'; alert: Alert }
  /** Already acknowledged (the first acknowledgement is kept) or resolved. */
  | { result: 'already'; alert: Alert }
  | { result: 'not_found' };

/** Open to acknowledged, once; `now` is the server clock (S10 AC2, AC3). */
export async function acknowledgeAlert(
  client: Queryable,
  shop: Pick<ShopContext, 'shopId'>,
  code: string,
  by: string,
  now: Date,
): Promise<AcknowledgeResult> {
  const { rows } = await client.query<AlertRow>(
    `update ops_alerts set status = 'acknowledged', acknowledged_by = $3, acknowledged_at = $4
      where shop_id = $1 and code = $2 and status = 'open'
      returning ${COLUMNS}`,
    [shop.shopId, code, by, now],
  );
  if (rows[0]) return { result: 'acknowledged', alert: toAlert(rows[0]) };
  const existing = await findAlert(client, shop, code);
  return existing ? { result: 'already', alert: existing } : { result: 'not_found' };
}

/** Mark an open or acknowledged alert resolved; false when it was not found or already resolved. */
export async function resolveAlert(client: Queryable, shop: Pick<ShopContext, 'shopId'>, code: string, now: Date): Promise<boolean> {
  const res = await client.query(
    `update ops_alerts set status = 'resolved', resolved_at = $3 where shop_id = $1 and code = $2 and status <> 'resolved'`,
    [shop.shopId, code, now],
  );
  return (res.rowCount ?? 0) > 0;
}

/** Record that the alert was emailed now. */
export async function markAlertSent(client: Queryable, shop: Pick<ShopContext, 'shopId'>, code: string, now: Date): Promise<void> {
  await client.query(
    'update ops_alerts set last_sent_at = $3, send_count = send_count + 1 where shop_id = $1 and code = $2',
    [shop.shopId, code, now],
  );
}

/** Open high-severity alerts not sent (or never sent) for `minutes` (S10 AC4). */
export async function alertsDueForResend(
  client: Queryable,
  shop: Pick<ShopContext, 'shopId'>,
  now: Date,
  minutes: number,
): Promise<Alert[]> {
  const { rows } = await client.query<AlertRow>(
    `select ${COLUMNS} from ops_alerts
      where shop_id = $1 and status = 'open' and severity = 'high'
        and coalesce(last_sent_at, first_at) <= $2::timestamptz - make_interval(mins => $3)
      order by last_at, code`,
    [shop.shopId, now, minutes],
  );
  return rows.map(toAlert);
}
