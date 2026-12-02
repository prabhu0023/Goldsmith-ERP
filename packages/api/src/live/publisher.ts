/**
 * The live publisher (EP-07-S1, S2, S7). It reads only committed outbox rows, so no client can
 * see a change that rolled back:
 *   - stamp(): give each unsent catalogue row the next sequence number of its shop's stream, in
 *     commit (insert) order, and mark it sent. The per-shop counter in live_streams is row-locked
 *     and only raised, so sequence numbers never go backwards or repeat, even with two publishers
 *     (two API processes) stamping at once. A stamped row is never stamped again after a restart.
 *   - tail(): the stamped rows of a shop after a sequence number, for delivery and replay.
 *   - prune(): clear the live columns of rows older than the replay window (the outbox row and its
 *     payload stay for other consumers); a resume from before it gets refetch_all.
 * Rows whose topic is not in the catalogue are never stamped (S11 AC3).
 * Each stamped row writes one log line after the commit (EP-37-S1 AC2): service live, operation
 * publish, the topic and sequence number, under the request id of the request that wrote it.
 */
import { LIVE_CATALOGUE, type LiveCatalogue, type LiveEnvelope, liveEntryFor, liveEnvelopeSchema } from '@goldsmith/shared';
import type pg from 'pg';
import { withTransaction } from '../db/transaction.js';
import { defaultLogger, type Logger } from '../observability/logger.js';
import type { ErrorLog } from '../pipeline/api-errors.js';
import type { Clock } from '../pipeline/server-clock.js';

/** One stamped live event as stored. */
export interface LiveRow {
  id: string;
  shopId: string;
  topic: string;
  seq: number;
  entityType: string;
  entityId: string;
  entityVersion: number;
  audience: { channels: string[]; exceptUserId?: string };
  createdAt: Date;
  publishedAt: Date;
}

export interface StreamState {
  /** The last sequence number given out on the shop's stream (0 before the first). */
  lastSeq: number;
  /** The highest sequence number already pruned (0 when nothing was). */
  prunedThrough: number;
}

export interface LivePublisherOptions {
  pool: pg.Pool;
  clock: Clock;
  /** The event registry; a proposed (G26) entry is one more key. */
  catalogue?: LiveCatalogue;
  /** Called after each stamp() commit with the rows it stamped, in sequence order per shop. */
  onRows?: (rows: LiveRow[]) => void;
  log: ErrorLog;
  /** One structured line per stamped row (EP-37-S1); defaults to stdout. */
  logger?: Logger;
  /** Rows stamped per transaction. */
  batchSize?: number;
  /** Stamp and prune only these shops' rows (tests share one database); every shop when unset. */
  shopIds?: readonly string[];
}

export interface LivePublisher {
  stamp(): Promise<LiveRow[]>;
  tail(shopId: string, afterSeq: number, limit?: number): Promise<LiveRow[]>;
  /** The envelope a client gets, or null (logged) when the row does not make a valid one. */
  toEnvelope(row: LiveRow): LiveEnvelope | null;
  /**
   * Take live rows published more than `windowMs` ago out of replay by clearing their live
   * columns (the outbox row and payload stay); returns how many went.
   */
  prune(windowMs: number): Promise<number>;
  streamState(shopId: string): Promise<StreamState>;
}

interface StoredRow {
  id: string;
  shop_id: string;
  topic: string;
  live_seq: string | null;
  entity_type: string;
  entity_id: string;
  entity_version: number;
  audience: LiveRow['audience'];
  created_at: Date;
  published_at: Date | null;
  request_id: string | null;
}

const COLUMNS =
  'id, shop_id, topic, live_seq, entity_type, entity_id, entity_version, audience, created_at, published_at, request_id';

const toRow = (r: StoredRow, seq = Number(r.live_seq), publishedAt = r.published_at as Date): LiveRow => ({
  id: r.id,
  shopId: r.shop_id,
  topic: r.topic,
  seq,
  entityType: r.entity_type,
  entityId: r.entity_id,
  entityVersion: r.entity_version,
  audience: r.audience,
  createdAt: r.created_at,
  publishedAt,
});

export function createLivePublisher({
  pool,
  clock,
  catalogue = LIVE_CATALOGUE,
  onRows,
  log,
  logger = defaultLogger,
  batchSize = 200,
  shopIds,
}: LivePublisherOptions): LivePublisher {
  const topics = Object.keys(catalogue);

  async function stamp(): Promise<LiveRow[]> {
    const requestIds = new Map<string, string | null>();
    const stamped = await withTransaction(pool, async (client) => {
      const { rows } = await client.query<StoredRow>(
        `select ${COLUMNS} from outbox_events
          where live_seq is null and entity_type is not null and topic = any($1::text[])
            and ($3::uuid[] is null or shop_id = any($3::uuid[]))
          order by insert_order
          for update skip locked
          limit $2`,
        [topics, batchSize, shopIds ?? null],
      );
      if (rows.length === 0) return [];
      const byShop = new Map<string, StoredRow[]>();
      for (const r of rows) byShop.set(r.shop_id, [...(byShop.get(r.shop_id) ?? []), r]);
      const publishedAt = clock.now();
      const out: LiveRow[] = [];
      // Lock the shop streams in one order, so two publishers cannot deadlock.
      for (const shopId of [...byShop.keys()].sort()) {
        const shopRows = byShop.get(shopId) as StoredRow[];
        await client.query('insert into live_streams (shop_id) values ($1) on conflict (shop_id) do nothing', [shopId]);
        const counter = await client.query<{ last_seq: string }>(
          'update live_streams set last_seq = last_seq + $2 where shop_id = $1 returning last_seq',
          [shopId, shopRows.length],
        );
        const first = Number(counter.rows[0].last_seq) - shopRows.length + 1;
        const seqs = shopRows.map((_, i) => first + i);
        await client.query(
          `update outbox_events o set live_seq = v.seq, published_at = $3
             from unnest($1::uuid[], $2::bigint[]) as v(id, seq)
            where o.id = v.id`,
          [shopRows.map((r) => r.id), seqs, publishedAt],
        );
        shopRows.forEach((r, i) => {
          out.push(toRow(r, seqs[i], publishedAt));
          requestIds.set(r.id, r.request_id);
        });
      }
      return out;
    });
    for (const row of stamped) {
      logger.line({
        requestId: requestIds.get(row.id) ?? null,
        service: 'live',
        operation: 'publish',
        outcome: 'ok',
        detail: { topic: row.topic, seq: row.seq },
      });
    }
    if (stamped.length > 0) onRows?.(stamped);
    return stamped;
  }

  async function tail(shopId: string, afterSeq: number, limit = 500): Promise<LiveRow[]> {
    const { rows } = await pool.query<StoredRow>(
      `select ${COLUMNS} from outbox_events
        where shop_id = $1 and live_seq > $2
        order by live_seq
        limit $3`,
      [shopId, afterSeq, limit],
    );
    return rows.map((r) => toRow(r));
  }

  function toEnvelope(row: LiveRow): LiveEnvelope | null {
    const entry = liveEntryFor(row.topic, catalogue);
    const parsed = entry
      ? liveEnvelopeSchema.safeParse({
          seq: row.seq,
          name: entry.name,
          entityType: row.entityType,
          entityId: row.entityId,
          entityVersion: row.entityVersion,
          emittedAt: row.createdAt.toISOString(),
          audience: row.audience,
        })
      : null;
    if (parsed?.success) return parsed.data;
    log('[live] outbox row does not make a valid envelope; not sent', {
      id: row.id,
      topic: row.topic,
      seq: row.seq,
      issues: parsed?.error.issues ?? 'unknown topic',
    });
    return null;
  }

  async function prune(windowMs: number): Promise<number> {
    const cutoff = new Date(clock.now().getTime() - windowMs);
    // Only the live columns are cleared: the row, its topic and payload stay for the outbox's
    // other consumers (EP-11, audit), and a cleared row is never stamped again (entity_type null).
    const { rows } = await pool.query<{ deleted: string }>(
      `with picked as (
         select id, shop_id, live_seq from outbox_events
          where live_seq is not null and published_at < $1
            and ($2::uuid[] is null or shop_id = any($2::uuid[]))
          for update
       ), gone as (
         update outbox_events o
            set live_seq = null, entity_type = null, entity_id = null, entity_version = null, audience = null
           from picked p
          where o.id = p.id
          returning p.shop_id, p.live_seq
       ), highest as (
         select shop_id, max(live_seq) as seq, count(*) as n from gone group by shop_id
       ), raised as (
         update live_streams s set pruned_through = greatest(s.pruned_through, h.seq)
           from highest h where s.shop_id = h.shop_id
       )
       select coalesce(sum(n), 0) as deleted from highest`,
      [cutoff, shopIds ?? null],
    );
    return Number(rows[0].deleted);
  }

  async function streamState(shopId: string): Promise<StreamState> {
    const { rows } = await pool.query<{ last_seq: string; pruned_through: string }>(
      'select last_seq, pruned_through from live_streams where shop_id = $1',
      [shopId],
    );
    const row = rows[0];
    return row ? { lastSeq: Number(row.last_seq), prunedThrough: Number(row.pruned_through) } : { lastSeq: 0, prunedThrough: 0 };
  }

  return { stamp, tail, toEnvelope, prune, streamState };
}
