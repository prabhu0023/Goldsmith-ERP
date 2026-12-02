/**
 * List Wishes queue (EP-33-S2, S3, S6 server part): one row per customer, occasion and day for
 * today and tomorrow in Asia/Kolkata, today first, then by name. The server sets each row's
 * group line, consent line and action from the current ledger entry and this year's wish; the
 * phone is returned only on call_instead rows. Birth and anniversary dates are never returned.
 */
import {
  addShopDays,
  type contract,
  formatShopTime,
  monthDayOf,
  occasionYear,
  shopDate,
  WISH_OCCASIONS,
  wishConsentLine,
  wishGroupLine,
  type WishOccasion,
} from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
import { readShopSettings } from '../settings/settings-store.js';
import { customerOccasionsOn, wishesOfYear } from './wish-store.js';
type QueueItem = Awaited<ReturnType<Handler<typeof contract.listWishesQueue>>>['items'][number];
export const listWishesQueue: Handler<typeof contract.listWishesQueue> = async (tx, ctx) => {
  const today = shopDate(ctx.at.getTime());
  const tomorrow = addShopDays(today, 1);
  const { settings } = await readShopSettings(tx.client, ctx.shop);
  const autoSend = settings.autoSendWishes;
  const customers = await customerOccasionsOn(tx.client, ctx.shop, { today, tomorrow });
  const days = [
    { when: 'today' as const, date: today, md: monthDayOf(today) },
    { when: 'tomorrow' as const, date: tomorrow, md: monthDayOf(tomorrow) },
  ];
  const wishes = await wishesOfYear(
    tx.client,
    ctx.shop,
    customers.map((c) => c.id),
    [...new Set(days.map((d) => occasionYear(d.date)))],
  );
  const wishOf = (customerId: string, occasion: WishOccasion, year: number) =>
    wishes.find((w) => w.customer_id === customerId && w.kind === occasion && w.occasion_year === year);
  const items: QueueItem[] = [];
  for (const day of days) {
    for (const c of customers) {
      for (const occasion of WISH_OCCASIONS) {
        const on = occasion === 'birthday' ? c.dob : c.anniversary;
        if (on === null) continue;
        const md = monthDayOf(on);
        if (md.month !== day.md.month || md.day !== day.md.day) continue;
        const optedIn = c.consent_kind === 'opt_in';
        const wish = wishOf(c.id, occasion, occasionYear(day.date));
        const done = wish !== undefined && wish.delivery_status !== 'failed';
        const action = done ? 'sent' : !optedIn ? 'call_instead' : day.when === 'today' ? 'send_now' : 'preview';
        items.push({
          customerId: c.code,
          name: c.name,
          occasion,
          when: day.when,
          group: c.customer_group,
          groupLine: wishGroupLine({ group: c.customer_group, lastPieceName: c.last_piece_name, pieceCount: c.piece_count }),
          pieceCount: c.piece_count,
          lastPieceName: c.last_piece_name,
          optedIn,
          consentLine: wishConsentLine({ optedIn, when: day.when, autoSend }),
          action,
          phone: action === 'call_instead' ? c.phone : null,
          wish: wish
            ? {
                id: wish.code,
                status: wish.delivery_status,
                sentAt: wish.sent_at?.toISOString() ?? null,
                sentAtLocal: wish.sent_at ? formatShopTime(wish.sent_at.getTime()) : null,
                failureReason: wish.failure_reason,
                senderName: wish.sender_name,
              }
            : null,
        });
      }
    }
  }
  return { ok: true, today, tomorrow, autoSend, count: items.length, items };
};
