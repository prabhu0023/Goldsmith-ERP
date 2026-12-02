/**
 * The 9 am wishes run (EP-10-S9, EP-33-S9). Daily at 09:00 Asia/Kolkata with the key
 * 'wishes:<date>', so the day's queue is handed over once. auto_send_wishes is read at run time.
 * The day's items still go to the outbox (nobody is filtered out there), and each item then goes
 * through EP-33's one send path, queueWish, in this transaction: consent, the one-per-year rule,
 * the latest approved template and the default sender are applied there, and the audit actor is
 * the Scheduler. Each item runs in a savepoint, so one customer's error does not stop the others;
 * the log names the customer code only.
 */
import { shopDate } from '@goldsmith/shared';
import type { JobDefinition } from '../job-definition.js';
import { readShopSettings } from '../../settings/settings-store.js';
import { emitOutboxEvent } from '../outbox.js';
import { queueWish } from '../../wishes/queue-wish.js';

interface WishRow {
  code: string;
  birthday: boolean;
  anniversary: boolean;
}

export const wishesJob: JobDefinition = {
  name: 'wishes-9am',
  label: 'wishes job',
  schedule: { kind: 'daily', hour: 9, minute: 0 },
  maxAttempts: 3,
  runIdempotencyKey: (date) => `wishes:${date}`,
  async handler(tx, ctx) {
    // A missing settings row answers the seed default (off), EP-13-S1 AC5.
    const { settings } = await readShopSettings(tx.client, ctx.shop);
    if (!settings.autoSendWishes) return;
    // The occurrence's own day, also when it runs late (catch-up) or is retried.
    const date = shopDate(ctx.dueAt.getTime());
    const monthDay = date.slice(5);
    const { rows } = await tx.client.query<WishRow>(
      `select code,
              coalesce(to_char(dob, 'MM-DD') = $2, false) as birthday,
              coalesce(to_char(anniversary, 'MM-DD') = $2, false) as anniversary
         from customers
        where shop_id = $1 and (to_char(dob, 'MM-DD') = $2 or to_char(anniversary, 'MM-DD') = $2)
        order by code`,
      [ctx.shop.shopId, monthDay],
    );
    const items: Array<{ customerId: string; kind: 'birthday' | 'anniversary' }> = [];
    for (const row of rows) {
      if (row.birthday) items.push({ customerId: row.code, kind: 'birthday' });
      if (row.anniversary) items.push({ customerId: row.code, kind: 'anniversary' });
    }
    await emitOutboxEvent(tx.client, ctx.shop, 'wishes.run_requested', { date, items }, ctx.now);
    for (const item of items) {
      await tx.client.query('savepoint wish_item');
      try {
        const queued = await queueWish(tx.client, ctx.shop, {
          customerCode: item.customerId,
          occasion: item.kind,
          date,
          actor: { kind: 'system' },
          now: ctx.now,
        });
        await tx.client.query('release savepoint wish_item');
        // Codes only: a refusal sentence may carry the customer's name.
        if (queued.outcome === 'refused') console.error(`[wishes] the 9 am wish for ${item.customerId} was refused`);
      } catch {
        await tx.client.query('rollback to savepoint wish_item');
        console.error(`[wishes] the 9 am wish for ${item.customerId} could not be queued`);
      }
    }
  },
};
