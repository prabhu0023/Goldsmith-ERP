/**
 * The notification consumer (EP-11-S3): turns committed outbox rows into notifications. It reads
 * only committed rows, so a rolled-back change notifies nobody (EP-07-S1).
 *
 * drain() takes one unhandled row at a time (`notified_at is null`, in insert order, `for update
 * skip locked`, so two api processes never take the same row), runs the topic's rule and stamps
 * notified_at in one transaction. A rule that throws rolls back and the row is retried on the next
 * pass; after MAX_NOTIFY_ATTEMPTS failures it is stamped and logged, so one bad row cannot hold
 * the others back. A topic with no rule is stamped, and logged unless it is one the engine does
 * not act on (NOT_NOTIFIED_TOPICS).
 *
 * start() drains after every commit that recorded a live event in this process (onLiveCommit),
 * and every `pollMs` (default 500 ms) for rows other processes and jobs wrote, which keeps an
 * in-app notice within about 1 second of its event (S4 AC4).
 *
 * Each row's rule runs in the request context of the request that wrote it (outbox_events
 * .request_id, or a new id), service notifications, so the notices and sends it schedules carry
 * the same id; one log line per row names the topic and the outcome (EP-37-S1 AC2).
 */
import type pg from 'pg';
import { loadShopContext, type ShopContext } from '../db/shop-context.js';
import { withTransaction } from '../db/transaction.js';
import { onLiveCommit } from '../live/live-wakeup.js';
import { defaultLogger, type Logger } from '../observability/logger.js';
import { newRequestId, type RequestContext, runWithContext } from '../observability/request-context.js';
import { runInTransaction, type Tx } from '../pipeline/operation-transaction.js';
import type { Clock } from '../pipeline/server-clock.js';
import { type ConsumedEvent, EVENT_RULES, type EventRule, NOT_NOTIFIED_TOPICS } from './event-rules.js';

export const MAX_NOTIFY_ATTEMPTS = 5;
export const DEFAULT_NOTIFY_POLL_MS = 500;

export type ConsumerLog = (message: string, detail?: unknown) => void;

export interface NotificationConsumerOptions {
  pool: pg.Pool;
  clock: Clock;
  rules?: Readonly<Record<string, EventRule>>;
  log?: ConsumerLog;
  /** One structured line per handled row (EP-37-S1); defaults to stdout. */
  logger?: Logger;
  /** Only these shops' rows (tests share one database); every shop when unset. */
  shopIds?: readonly string[];
  pollMs?: number;
}

export interface NotificationConsumer {
  /** Handle every unhandled row; resolves to how many were handled. */
  drain(): Promise<number>;
  start(): void;
  stop(): Promise<void>;
}

interface OutboxRow {
  id: string;
  shop_id: string;
  topic: string;
  payload: Record<string, unknown> | null;
  entity_id: string | null;
  notify_attempts: number;
  request_id: string | null;
}

export function createNotificationConsumer(options: NotificationConsumerOptions): NotificationConsumer {
  const { pool, clock, rules = EVENT_RULES, shopIds, pollMs = DEFAULT_NOTIFY_POLL_MS } = options;
  const log: ConsumerLog = options.log ?? ((message, detail) => console.error(message, detail ?? ''));
  const logger = options.logger ?? defaultLogger;
  const shops = new Map<string, ShopContext>();

  async function shopOf(client: pg.PoolClient, shopId: string): Promise<ShopContext> {
    let shop = shops.get(shopId);
    if (!shop) {
      shop = await loadShopContext(client, shopId);
      shops.set(shopId, shop);
    }
    return shop;
  }

  /** Handle one row; 'none' when nothing is left, 'failed' when its rule threw. */
  async function handleOne(skip: readonly string[]): Promise<{ outcome: 'none' } | { outcome: 'done' | 'failed'; id: string }> {
    let claimed: OutboxRow | undefined;
    let context: RequestContext | undefined;
    const started = performance.now();
    const line = (outcome: 'ok' | 'error'): void => {
      if (!claimed || !context) return;
      logger.line({
        requestId: context.requestId,
        service: context.service,
        operation: claimed.topic,
        outcome,
        durationMs: Math.round(performance.now() - started),
        detail: { eventId: claimed.id },
      });
    };
    try {
      await runInTransaction(
        pool,
        async (tx) => {
          const { rows } = await tx.client.query<OutboxRow>(
            `select id, shop_id, topic, payload, entity_id, notify_attempts, request_id from outbox_events
              where notified_at is null
                and ($1::uuid[] is null or shop_id = any($1::uuid[]))
                and not (id = any($2::uuid[]))
              order by insert_order
              for update skip locked
              limit 1`,
            [shopIds ?? null, skip],
          );
          claimed = rows[0];
          if (!claimed) return;
          const row = claimed;
          context = { requestId: row.request_id ?? newRequestId(), service: 'notifications', operation: row.topic };
          await runWithContext(context, () => handleRow(tx, row));
        },
        (message, err) => log(message, err),
      );
    } catch (err) {
      if (!claimed) throw err;
      line('error');
      await recordFailure(claimed, err);
      return { outcome: 'failed', id: claimed.id };
    }
    line('ok');
    return claimed ? { outcome: 'done', id: claimed.id } : { outcome: 'none' };
  }
  /** Run the row's rule and stamp it, in the claim's transaction. */
  async function handleRow(tx: Tx, claimed: OutboxRow): Promise<void> {
    const rule = Object.hasOwn(rules, claimed.topic) ? rules[claimed.topic] : undefined;
    const now = clock.now();
    if (rule) {
      const event: ConsumedEvent = {
        id: claimed.id,
        topic: claimed.topic,
        payload: claimed.payload ?? {},
        entityId: claimed.entity_id,
      };
      await rule(tx, event, { shop: await shopOf(tx.client, claimed.shop_id), now, log });
    } else if (!NOT_NOTIFIED_TOPICS.has(claimed.topic)) {
      log(`[notify] no rule for ${claimed.topic}; ignored`, { id: claimed.id });
    }
    await tx.client.query('update outbox_events set notified_at = $2 where id = $1', [claimed.id, now]);
  }

  async function recordFailure(row: OutboxRow, err: unknown): Promise<void> {
    const attempts = row.notify_attempts + 1;
    const giveUp = attempts >= MAX_NOTIFY_ATTEMPTS;
    await withTransaction(pool, (client) =>
      client.query(
        `update outbox_events set notify_attempts = $2, notified_at = case when $3 then $4::timestamptz else notified_at end
          where id = $1 and notified_at is null`,
        [row.id, attempts, giveUp, clock.now()],
      ),
    );
    log(
      giveUp
        ? `[notify] ${row.topic} failed ${attempts} times; given up`
        : `[notify] ${row.topic} failed (attempt ${attempts}); will retry`,
      { id: row.id, error: err instanceof Error ? err.message : String(err) },
    );
  }

  async function drain(): Promise<number> {
    let handled = 0;
    const failed: string[] = [];
    for (;;) {
      const result = await handleOne(failed);
      if (result.outcome === 'none') return handled;
      if (result.outcome === 'failed') failed.push(result.id);
      else handled += 1;
    }
  }

  let running = false;
  let timer: NodeJS.Timeout | undefined;
  let inFlight: Promise<void> | undefined;
  let again = false;
  let unsubscribe: (() => void) | undefined;

  function kick(): void {
    if (!running) return;
    if (inFlight) {
      again = true;
      return;
    }
    if (timer) clearTimeout(timer);
    timer = undefined;
    inFlight = drain()
      .then(
        () => undefined,
        (err: unknown) => log('[notify] drain failed', err),
      )
      .finally(() => {
        inFlight = undefined;
        if (!running) return;
        if (again) {
          again = false;
          kick();
        } else timer = setTimeout(kick, pollMs);
      });
  }

  return {
    drain,
    start() {
      if (running) return;
      running = true;
      unsubscribe = onLiveCommit(kick);
      kick();
    },
    async stop() {
      running = false;
      unsubscribe?.();
      if (timer) clearTimeout(timer);
      timer = undefined;
      await inFlight;
    },
  };
}
