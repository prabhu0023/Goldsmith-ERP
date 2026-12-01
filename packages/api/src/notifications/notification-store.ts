/**
 * The notification store (EP-11-S1, S2, S9, S12 AC3, S13 AC4). Internal functions for the
 * notification service only: no contract operation creates a notification or records a delivery
 * receipt, so a browser session cannot reach them (S1 AC5).
 *
 * createNotifications runs in the caller's transaction (the event consumer's, or a job's):
 *   - the kind's template and the shop's channel settings are read now, so a changed setting
 *     applies to the next event (S3 AC5, S9 AC2);
 *   - each recipient gets one row per routed channel (routeChannels), the app row always;
 *   - the dedupe key (source, recipient, channel) is unique per shop and the insert does nothing
 *     on conflict, so a redelivered event or a second worker creates no second row (S1 AC2, AC3);
 *   - a template variable the notice does not supply fails every row with "missing variable"
 *     and schedules nothing (S2 AC4);
 *   - a new app row is pushed live on the recipient's user channel ("Notification changed");
 *   - a whatsapp or email row gets its delivery job (notify-deliver) in the same transaction; a
 *     whatsapp send is held through the quiet hours (whatsappSendAt).
 */
import {
  canAdvanceStatus,
  type ChannelPreference,
  type DeliveryStatus,
  MissingVariableError,
  type NoticeGroup,
  type NotificationChannel,
  type RoleId,
  renderTemplate,
  routeChannels,
  type TemplateVariables,
  whatsappSendAt,
} from '@goldsmith/shared';
import type pg from 'pg';
import { nextCode } from '../db/codes.js';
import type { ShopContext } from '../db/shop-context.js';
import { scheduleJob } from '../jobs/job-store.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import type { Tx } from '../pipeline/operation-transaction.js';

type Queryable = pg.Pool | pg.PoolClient;

export const NOTIFY_DELIVER_JOB = 'notify-deliver';
/** Attempts per whatsapp or email send (EP-11-S14); the waits are EP-10's doubling backoff. */
export const NOTIFY_DELIVER_MAX_ATTEMPTS = 5;
export const MISSING_VARIABLE = 'missing variable';

export interface NotificationTemplate {
  id: string;
  kind: string;
  group: NoticeGroup;
  subject: string | null;
  text: string;
  body: string | null;
  whatsappRef: string | null;
}

interface TemplateRow {
  id: string;
  kind: string;
  notice_group: NoticeGroup;
  subject: string | null;
  text: string;
  body: string | null;
  whatsapp_template_ref: string | null;
}

const toTemplate = (r: TemplateRow): NotificationTemplate => ({
  id: r.id,
  kind: r.kind,
  group: r.notice_group,
  subject: r.subject,
  text: r.text,
  body: r.body,
  whatsappRef: r.whatsapp_template_ref,
});

export async function loadTemplate(client: Queryable, shop: ShopContext, kind: string): Promise<NotificationTemplate> {
  const { rows } = await client.query<TemplateRow>(
    `select id, kind, notice_group, subject, text, body, whatsapp_template_ref
       from notification_templates where shop_id = $1 and kind = $2`,
    [shop.shopId, kind],
  );
  if (!rows[0]) throw new Error(`The shop has no notification template for ${JSON.stringify(kind)}`);
  return toTemplate(rows[0]);
}

/** The notice's text, and for email its subject and second line, rendered from the template. */
export interface RenderedNotice {
  subject: string;
  text: string;
  body: string | null;
}

export function renderNotice(template: NotificationTemplate, vars: TemplateVariables, opts: { html?: boolean } = {}): RenderedNotice {
  const text = renderTemplate(template.text, vars, opts);
  return {
    subject: template.subject === null ? renderTemplate(template.text, vars) : renderTemplate(template.subject, vars),
    text,
    body: template.body === null ? null : renderTemplate(template.body, vars, opts),
  };
}

interface ChannelSettingsRow {
  notify_whatsapp: boolean;
  notify_app: boolean;
  notify_email: boolean;
  staff_notify_whatsapp: boolean;
  staff_notify_app: boolean;
  staff_notify_email: boolean;
  karigar_notify_whatsapp: boolean;
  karigar_notify_app: boolean;
  karigar_notify_email: boolean;
}

/** Each role's channel setting: the owner's notifyChannels, staff and karigar as the owner set them. */
async function channelSettings(client: Queryable, shop: ShopContext): Promise<Record<RoleId, ChannelPreference>> {
  const { rows } = await client.query<ChannelSettingsRow>(
    `select notify_whatsapp, notify_app, notify_email, staff_notify_whatsapp, staff_notify_app, staff_notify_email,
            karigar_notify_whatsapp, karigar_notify_app, karigar_notify_email
       from settings where shop_id = $1`,
    [shop.shopId],
  );
  const s = rows[0];
  if (!s) throw new Error('The shop has no settings row');
  return {
    owner: { whatsapp: s.notify_whatsapp, app: s.notify_app, email: s.notify_email },
    staff: { whatsapp: s.staff_notify_whatsapp, app: s.staff_notify_app, email: s.staff_notify_email },
    karigar: { whatsapp: s.karigar_notify_whatsapp, app: s.karigar_notify_app, email: s.karigar_notify_email },
  };
}

export const dedupeKey = (sourceKey: string, recipientUserId: string, channel: NotificationChannel): string =>
  `${sourceKey}:${recipientUserId}:${channel}`;

export interface CreateNotificationsInput {
  /** The outbox row id, 'escalate:<lead id>', or 'link:<password link id>'. */
  sourceKey: string;
  /** The catalogue name of the event, or the job or flow that caused the notice. */
  sourceEventName: string;
  kind: string;
  entityType: string | null;
  entityId: string | null;
  variables: TemplateVariables;
  /** User ids; duplicates are ignored. */
  recipients: readonly string[];
  /** Server time (UTC). */
  at: Date;
}

export interface CreatedNotification {
  id: string;
  code: string;
  recipientUserId: string;
  channel: NotificationChannel;
  status: DeliveryStatus;
}

interface RecipientRow {
  id: string;
  role: RoleId;
  email: string;
}

export async function createNotifications(tx: Tx, shop: ShopContext, input: CreateNotificationsInput): Promise<CreatedNotification[]> {
  const recipientIds = [...new Set(input.recipients)];
  if (recipientIds.length === 0) return [];
  const client = tx.client;
  const template = await loadTemplate(client, shop, input.kind);
  const settings = await channelSettings(client, shop);
  const { rows: users } = await client.query<RecipientRow>(
    'select id, role, email from users where shop_id = $1 and id = any($2::uuid[]) order by id',
    [shop.shopId, recipientIds],
  );
  let renderError: string | null = null;
  try {
    renderNotice(template, input.variables);
  } catch (err) {
    if (!(err instanceof MissingVariableError)) throw err;
    renderError = MISSING_VARIABLE;
  }
  const status: DeliveryStatus = renderError === null ? 'queued' : 'failed';
  const created: CreatedNotification[] = [];
  for (const user of users) {
    const channels = routeChannels({
      group: template.group,
      channels: settings[user.role],
      hasEmail: user.email.trim() !== '',
      whatsappRef: template.whatsappRef,
    });
    for (const channel of channels) {
      const key = dedupeKey(input.sourceKey, user.id, channel);
      const exists = await client.query('select 1 from notifications where shop_id = $1 and dedupe_key = $2', [shop.shopId, key]);
      if (exists.rows.length > 0) continue;
      const code = await nextCode(client, shop, { table: 'notifications', prefix: `NT-${input.at.getUTCFullYear()}`, pad: 5 });
      const { rows } = await client.query<{ id: string }>(
        `insert into notifications (shop_id, code, recipient_user_id, kind, notice_group, source_event_name, source_key,
           entity_type, entity_id, template_id, variables, channel, status, created_at, last_error, dedupe_key)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
         on conflict (shop_id, dedupe_key) do nothing
         returning id`,
        [
          shop.shopId,
          code,
          user.id,
          template.kind,
          template.group,
          input.sourceEventName,
          input.sourceKey,
          input.entityType,
          input.entityId,
          template.id,
          JSON.stringify(input.variables),
          channel,
          status,
          input.at,
          renderError,
          key,
        ],
      );
      const id = rows[0]?.id;
      if (!id) continue;
      created.push({ id, code, recipientUserId: user.id, channel, status });
      if (channel === 'app') {
        await emitLiveEvent(tx, shop, 'notification.changed', {
          entityId: code,
          entityVersion: 1,
          at: input.at,
          recipientUserId: user.id,
        });
      } else if (status === 'queued') {
        await scheduleDelivery(client, shop, { id, code, channel, at: input.at });
      }
    }
  }
  return created;
}

/**
 * The record of an account email (EP-11-S12 AC6, FR-11-17): one email row for the user, whatever
 * notifyChannels says, holding no link or token (the link exists only in memory until it is
 * mailed). The mailer marks it sent or failed after the commit; it gets no delivery job, because
 * the link cannot be rebuilt for a retry. Returns the row id.
 */
export async function recordAccountEmail(
  client: pg.PoolClient,
  shop: Pick<ShopContext, 'shopId'>,
  input: { userId: string; linkId: string; purpose: 'activation' | 'reset'; at: Date },
): Promise<string | null> {
  const kind = input.purpose === 'activation' ? 'account_activation' : 'password_reset';
  const template = await loadTemplate(client, shop as ShopContext, kind);
  const sourceKey = `link:${input.linkId}`;
  const code = await nextCode(client, shop as ShopContext, { table: 'notifications', prefix: `NT-${input.at.getUTCFullYear()}`, pad: 5 });
  const { rows } = await client.query<{ id: string }>(
    `insert into notifications (shop_id, code, recipient_user_id, kind, notice_group, source_event_name, source_key,
       entity_type, entity_id, template_id, variables, channel, status, created_at, dedupe_key)
     values ($1, $2, $3, $4, $5, $6, $7, null, null, $8, '{}', 'email', 'queued', $9, $10)
     on conflict (shop_id, dedupe_key) do nothing
     returning id`,
    [
      shop.shopId,
      code,
      input.userId,
      kind,
      template.group,
      input.purpose === 'activation' ? 'Activation link issued' : 'Reset link issued',
      sourceKey,
      template.id,
      input.at,
      dedupeKey(sourceKey, input.userId, 'email'),
    ],
  );
  return rows[0]?.id ?? null;
}

/** Put the delivery job of a whatsapp or email row (EP-11-S12, S13, S14). */
export async function scheduleDelivery(
  client: Queryable,
  shop: ShopContext,
  row: { id: string; code: string; channel: NotificationChannel; at: Date },
): Promise<void> {
  const dueAt = row.channel === 'whatsapp' ? new Date(whatsappSendAt(row.at.getTime())) : row.at;
  await scheduleJob(client, shop, {
    jobName: NOTIFY_DELIVER_JOB,
    runKey: row.id,
    dueAt,
    maxAttempts: NOTIFY_DELIVER_MAX_ATTEMPTS,
    now: row.at,
    payload: { notificationId: row.id },
    idempotencyKey: `notify:${row.code}`,
  });
}

/**
 * Apply a provider receipt (EP-11-S13 AC2, AC3): the row found by its provider message id moves
 * only forward; read sets read_at. Internal: for the WhatsApp receipt handler (EP-12) and the
 * email sender. True when the row changed.
 */
export async function recordDeliveryReceipt(
  client: Queryable,
  shop: ShopContext,
  receipt: { providerMessageId: string; status: DeliveryStatus; at: Date },
): Promise<boolean> {
  const { rows } = await client.query<{ id: string; status: DeliveryStatus }>(
    'select id, status from notifications where shop_id = $1 and provider_message_id = $2 for update',
    [shop.shopId, receipt.providerMessageId],
  );
  const row = rows[0];
  if (!row || !canAdvanceStatus(row.status, receipt.status)) return false;
  await client.query(
    `update notifications
        set status = $3, read_at = case when $3 = 'read' then coalesce(read_at, $4) else read_at end
      where shop_id = $1 and id = $2`,
    [shop.shopId, row.id, receipt.status, receipt.at],
  );
  return true;
}
