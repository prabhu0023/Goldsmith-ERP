/**
 * The one wish send path (EP-33-S4, S5, S9, S10, S13), used by Send now and by the 9 am run, in
 * the caller's transaction. In order:
 *   0. WhatsApp quiet hours (EP-11, 21:00 to 09:00 Asia/Kolkata): from 21:00 a wish is refused, so
 *      none goes out at night or after its day; before 09:00 it is queued and its job is due at
 *      09:00 (whatsappSendAt);
 *   1. the customer row is locked, so two sends for one customer run one after the other (S10 AC2);
 *      a missing or erased customer is refused;
 *   2. the occasion must be on `date` (Asia/Kolkata): tomorrow's and other days' are refused (S4 AC3);
 *   3. consent from the ledger, read now (EP-39 consentAtSend): not opted in is skipped and stores
 *      nothing, so a later opt-in can still be wished the same day (S5 AC1, AC4);
 *   4. the latest approved template version; none approved is refused with EP-12's sentence; the
 *      sender is the named slot or the default slot; with wish slots set but none switched on the
 *      wish is refused (with no slot set, EP-12's default sender is used);
 *   5. the row is claimed on the unique key (customer, occasion, year): an existing wish answers
 *      "already wished this year"; a failed one is set back to queued and sent again on the same
 *      row (S10 AC5);
 *   6. wish_sent is written (no phone, name or text), or wish_resent for a failed wish queued
 *      again, so each wish has one wish_sent entry (S13 AC1); one wish-send job is scheduled and
 *      makes the provider call outside this transaction (wish-send-job.ts). The entry records the
 *      queued wish: whether it went out is the row's delivery_status.
 */
import {
  addShopDays,
  monthDayOf,
  occasionYear,
  QUIET_HOURS,
  type RoleId,
  shopDate,
  shopDateTime,
  WISH_MESSAGES,
  type WishOccasion,
  whatsappSendAt,
} from '@goldsmith/shared';
import type pg from 'pg';
import { appendAudit, type AuditActor, SYSTEM_ACTORS } from '../audit/audit-writer.js';
import { consentAtSend } from '../customers/consent-at-send.js';
import { nextCode } from '../db/codes.js';
import type { ShopContext } from '../db/shop-context.js';
import { scheduleJob } from '../jobs/job-store.js';
import { notApprovedSentence } from '../whatsapp/outbound.js';
import { latestApprovedTemplate, latestTemplate, wishSlots } from './wish-store.js';
export const WISH_SEND_JOB = 'wish-send';
export const WISH_SEND_MAX_ATTEMPTS = 5;
export type WishActor = { kind: 'user'; id: string; name: string; role: RoleId } | { kind: 'system' };
export interface QueueWishInput {
  customerCode: string;
  occasion: WishOccasion;
  /** The shop date (YYYY-MM-DD) the wish is sent on. */
  date: string;
  /** The wish sender slot; the default slot when unset. The caller has checked it is active. */
  senderSlot?: 1 | 2;
  actor: WishActor;
  now: Date;
}
export type QueueWishOutcome = 'queued' | 'already_wished' | 'skipped_not_opted_in' | 'refused';
export interface QueueWishResult {
  customerId: string;
  occasion: WishOccasion;
  outcome: QueueWishOutcome;
  message: string | null;
  wishId: string | null;
}
const OCCASION_LABEL: Record<WishOccasion, string> = { birthday: 'Birthday', anniversary: 'Anniversary' };
function sameMonthDay(isoDate: string, day: string): boolean {
  const a = monthDayOf(isoDate);
  const b = monthDayOf(day);
  return a.month === b.month && a.day === b.day;
}
export async function queueWish(client: pg.PoolClient, shop: ShopContext, input: QueueWishInput): Promise<QueueWishResult> {
  const { customerCode, occasion, date, now } = input;
  const result = (outcome: QueueWishOutcome, message: string | null, wishId: string | null = null): QueueWishResult => ({
    customerId: customerCode,
    occasion,
    outcome,
    message,
    wishId,
  });
  if (now.getTime() >= shopDateTime(shopDate(now.getTime()), QUIET_HOURS.fromHour, 0)) return result('refused', WISH_MESSAGES.quietHours);
  const { rows } = await client.query<{ id: string; code: string; name: string; dob: string | null; anniversary: string | null; status: string }>(
    `select id, code, name, dob::text as dob, anniversary::text as anniversary, status
       from customers where shop_id = $1 and code = $2 for update`,
    [shop.shopId, customerCode],
  );
  const customer = rows[0];
  if (customer?.status !== 'active') return result('refused', `Customer ${customerCode} was not found.`);
  const on = occasion === 'birthday' ? customer.dob : customer.anniversary;
  if (on === null || !sameMonthDay(on, date)) {
    if (on !== null && sameMonthDay(on, addShopDays(date, 1))) return result('refused', WISH_MESSAGES.tomorrow);
    return result('refused', WISH_MESSAGES.notDue(customer.name, occasion));
  }
  const consent = await consentAtSend(client, shop, customer.code);
  if (!consent.allowed) return result('skipped_not_opted_in', WISH_MESSAGES.notOptedIn(customer.name));
  const template = await latestApprovedTemplate(client, shop, occasion);
  if (!template) {
    const latest = await latestTemplate(client, shop, occasion);
    return result('refused', notApprovedSentence(latest?.provider_template_name ?? `wish_${occasion}`));
  }
  const slots = await wishSlots(client, shop);
  const sender =
    input.senderSlot === undefined
      ? slots.find((s) => s.wish_default && s.active)
      : slots.find((s) => s.wish_sender_slot === input.senderSlot);
  if (slots.length > 0 && !sender?.active) return result('refused', WISH_MESSAGES.noActiveSender);
  const year = occasionYear(date);
  const userId = input.actor.kind === 'user' ? input.actor.id : null;
  const choice = [sender?.id ?? null, template.id, template.version, userId];
  // The customer row is locked, so this read and the insert below see every committed wish.
  const existing = await client.query<{ code: string; delivery_status: string }>(
    'select code, delivery_status from wishes where shop_id = $1 and customer_id = $2 and kind = $3 and occasion_year = $4',
    [shop.shopId, customer.id, occasion, year],
  );
  let wishCode: string;
  let runKey: string;
  let resent = false;
  const earlier = existing.rows[0];
  if (earlier) {
    // A failed wish is sent again on the same row; any other state means it was already wished.
    if (earlier.delivery_status !== 'failed') return result('already_wished', WISH_MESSAGES.alreadyWished);
    await client.query(
      `update wishes
          set delivery_status = 'queued', failure_reason = null,
              sender_identity_id = $3, template_id = $4, template_version = $5, sent_by_user_id = $6
        where shop_id = $1 and code = $2`,
      [shop.shopId, earlier.code, ...choice],
    );
    const jobs = await client.query<{ n: number }>(
      `select count(*)::int as n from pending_jobs where shop_id = $1 and job_name = $2 and payload->>'wishId' = $3`,
      [shop.shopId, WISH_SEND_JOB, earlier.code],
    );
    wishCode = earlier.code;
    runKey = `${earlier.code}:${jobs.rows[0].n + 1}`;
    resent = true;
  } else {
    const code = await nextCode(client, shop, { table: 'wishes', prefix: `WS-${now.getUTCFullYear()}`, pad: 5 });
    const inserted = await client.query<{ code: string }>(
      `insert into wishes (shop_id, code, at, customer_id, kind, occasion_year, sender_identity_id, template_id, template_version,
         queued_at, delivery_status, sent_by_user_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $3, 'queued', $10)
       on conflict on constraint wishes_one_per_year do nothing
       returning code`,
      [shop.shopId, code, now, customer.id, occasion, year, ...choice],
    );
    if (!inserted.rows[0]) return result('already_wished', WISH_MESSAGES.alreadyWished);
    wishCode = code;
    runKey = code;
  }
  const actor: AuditActor =
    input.actor.kind === 'user'
      ? { kind: 'user', id: input.actor.id, name: input.actor.name, role: input.actor.role }
      : { kind: 'system', name: SYSTEM_ACTORS.scheduler };
  await appendAudit(client, {
    shopId: shop.shopId,
    at: now,
    actor,
    kind: resent ? 'wish_resent' : 'wish_sent',
    entityType: 'wish',
    entityId: wishCode,
    summary: `${OCCASION_LABEL[occasion]} wish ${wishCode} for ${customer.code} queued${resent ? ' again' : ''}`,
    after: {
      customerId: customer.code,
      occasion,
      occasionYear: year,
      senderSlot: sender?.wish_sender_slot ?? null,
      templateVersion: template.version,
    },
  });
  await scheduleJob(client, shop, {
    jobName: WISH_SEND_JOB,
    runKey,
    dueAt: new Date(whatsappSendAt(now.getTime())),
    maxAttempts: WISH_SEND_MAX_ATTEMPTS,
    now,
    payload: { wishId: wishCode },
  });
  return result('queued', null, wishCode);
}
