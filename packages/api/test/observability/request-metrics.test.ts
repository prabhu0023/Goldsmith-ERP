/**
 * Request metrics (EP-37-S9): the request logger counts each request per UTC minute, operation
 * and outcome in memory; flush upserts the counts into request_metrics (for the installation's
 * shop in the api; for the test's own shop here) and never throws.
 */
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRequestMetrics, metricOperation, OTHER_OPERATION, type RequestSample } from '../../src/observability/request-metrics.js';
import { describeDb, newShop, testPool } from '../db/db-test-helpers.js';
import { startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';
import { captureLogger } from './log-capture.js';
interface MetricRow {
  operation: string;
  outcome: string;
  count: number;
  total_ms: number;
}
async function rowsAt(pool: pg.Pool, shopId: string, minute: string): Promise<MetricRow[]> {
  const { rows } = await pool.query<MetricRow>(
    `select operation, outcome, count, total_ms from request_metrics where shop_id = $1 and minute = $2 order by operation, outcome`,
    [shopId, new Date(minute)],
  );
  return rows;
}
describe('metricOperation', () => {
  it('keeps a named operation and counts an unnamed path as other', () => {
    expect(metricOperation('markLeadLost')).toBe('markLeadLost');
    expect(metricOperation('GET /favicon.ico')).toBe(OTHER_OPERATION);
  });
});
describeDb('EP-37-S9 request metrics', () => {
  let pool: pg.Pool;
  let shopId: string;
  beforeAll(async () => {
    pool = testPool(2);
    shopId = (await newShop(pool, 'Metrics shop')).shopId;
  });
  afterAll(async () => {
    await pool.end();
  });
  it('adds up requests per minute and outcome, and a second flush adds to the stored counts', async () => {
    const capture = captureLogger();
    let now = new Date('2031-03-04T05:06:10.000Z');
    const metrics = createRequestMetrics({ logger: capture.logger, now: () => now, shopId });
    metrics.record({ service: 'api', operation: 'markLeadLost', outcome: 'ok', durationMs: 12 });
    metrics.record({ service: 'api', operation: 'markLeadLost', outcome: 'ok', durationMs: 8 });
    metrics.record({ service: 'api', operation: 'markLeadLost', outcome: 'refused', durationMs: 3 });
    expect(await metrics.flush(pool)).toBe(2);
    expect(await metrics.flush(pool)).toBe(0);
    now = new Date('2031-03-04T05:06:50.000Z');
    metrics.record({ service: 'api', operation: 'markLeadLost', outcome: 'ok', durationMs: 5 });
    metrics.record({ service: 'api', operation: 'GET /nowhere', outcome: 'refused', durationMs: 1 });
    expect(await metrics.flush(pool)).toBe(2);
    expect(await rowsAt(pool, shopId, '2031-03-04T05:06:00.000Z')).toEqual([
      { operation: 'markLeadLost', outcome: 'ok', count: 3, total_ms: 25 },
      { operation: 'markLeadLost', outcome: 'refused', count: 1, total_ms: 3 },
      { operation: 'other', outcome: 'refused', count: 1, total_ms: 1 },
    ]);
    expect(capture.raw).toEqual([]);
  });
  it('logs a failed flush instead of throwing', async () => {
    const capture = captureLogger();
    const metrics = createRequestMetrics({ logger: capture.logger, shopId });
    metrics.record({ service: 'api', operation: 'readHealth', outcome: 'ok', durationMs: 1 });
    const broken = { query: () => Promise.reject(new Error('connection refused')) } as unknown as pg.Pool;
    expect(await metrics.flush(broken)).toBe(0);
    expect(capture.lines()).toEqual([
      expect.objectContaining({ service: 'metrics', operation: 'flush', outcome: 'error', detail: expect.objectContaining({ droppedRows: 1 }) }),
    ]);
  });
  describe('fed by the request logger', () => {
    let h: UsersHarness;
    const samples: RequestSample[] = [];
    beforeAll(async () => {
      h = await startUsersHarness({ metrics: { record: (sample) => void samples.push(sample), flush: async () => 0 } });
    });
    afterAll(async () => {
      await h?.close();
    });
    it('counts each request once with its outcome, refusals apart from errors', async () => {
      expect((await fetch(`${h.base}/health`)).status).toBe(200);
      expect((await h.call('markLeadLost', { leadId: 'LD-2026-1', reason: 'x' })).status).toBe(401);
      expect((await h.call('markLeadLost', { leadId: 'LD-2026-404', reason: 'Customer went elsewhere.' }, { session: h.session })).status).toBe(404);
      expect((await fetch(`${h.base}/nowhere`)).status).toBe(404);
      await new Promise((r) => setTimeout(r, 20));
      const metrics = createRequestMetrics({ logger: captureLogger().logger, now: () => new Date('2031-03-05T07:08:30.000Z'), shopId: h.shop.shopId });
      for (const sample of samples) metrics.record(sample);
      await metrics.flush(h.pool);
      const rows = await rowsAt(h.pool, h.shop.shopId, '2031-03-05T07:08:00.000Z');
      expect(rows.map(({ operation, outcome, count }) => ({ operation, outcome, count }))).toEqual([
        { operation: 'markLeadLost', outcome: 'refused', count: 2 },
        { operation: 'other', outcome: 'refused', count: 1 },
        { operation: 'readHealth', outcome: 'ok', count: 1 },
      ]);
    });
  });
});
