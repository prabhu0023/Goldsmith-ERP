/**
 * The metal pool switched off (`metalPoolEnabled` false, the shipped default, migration
 * 20261209T1158). A job keeps its gold issued but draws nothing from the pool, so a job is sent
 * even with an empty pool; a cancel and a scrap post no pool entry; the owner's own postings are
 * refused; turning the setting on in Shop settings brings the ledger back.
 */
import { POOL_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { jobAudits, type JobShop, jobVersion, newJobShop, sendInput, sendJob } from '../karigar-jobs/job-api-helpers.js';
import { auditOfKind, ownerScrapOn, parkedWithRequest, POOL_UNITS, poolUnits, recoveredEntries, scrapRows, startScrapHarness } from '../scrap/scrap-test-helpers.js';
import type { StockOutHarness } from '../stock/stock-out-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { poolBalance } from './pool-api-helpers.js';

const SWITCHED_OFF = { status: 422, body: { code: 'rule_refused', message: POOL_MESSAGES.switchedOff } };

const switchPool = (h: Harness, shopId: string, on: boolean) =>
  h.pool.query('update settings set metal_pool_enabled = $2 where shop_id = $1', [shopId, on]);

const entryCount = async (h: Harness, shopId: string) =>
  (await h.pool.query<{ n: number }>('select count(*)::int as n from pool_entries where shop_id = $1', [shopId])).rows[0].n;

describeDb('metal pool switched off: jobs and owner postings', () => {
  let h: Harness;

  beforeAll(async () => {
    h = await startHarness({ production: true });
  });

  afterAll(async () => {
    await h?.close();
  });

  const offShop = async (poolUnits = 0): Promise<JobShop> => {
    const s = await newJobShop(h, { poolUnits });
    await switchPool(h, s.shop.shopId, false);
    return s;
  };

  it('a new shop starts with the pool off and Read Settings says so', async () => {
    const s = await newJobShop(h, { poolUnits: 0 });
    await h.pool.query('update settings set metal_pool_enabled = default where shop_id = $1', [s.shop.shopId]);
    const read = await h.call('readSettings', {}, { session: s.owner });
    expect(read.status).toBe(200);
    expect((read.body.settings as Record<string, unknown>).metalPoolEnabled).toBe(false);
  });

  it('a job is sent with an empty pool: the gold issued is kept on the job, nothing is drawn', async () => {
    const s = await offShop();
    const jobId = await sendJob(h, s);
    const job = await h.pool.query<{ gold_issued_units: number }>('select gold_issued_units from karigar_jobs where shop_id = $1 and code = $2', [
      s.shop.shopId,
      jobId,
    ]);
    expect(Number(job.rows[0].gold_issued_units)).toBe(1_624_000);
    expect(await entryCount(h, s.shop.shopId)).toBe(0);
  });

  it('a job with zero gold issued is still refused', async () => {
    const s = await offShop();
    const res = await h.call('createOrderCopyAndJob', sendInput(s, { goldIssuedG: '0.0000' }), { session: s.staff });
    expect(res.status).toBe(400);
    expect(await entryCount(h, s.shop.shopId)).toBe(0);
  });

  it('the pool balance does not move while it is off', async () => {
    const s = await offShop(8_125_800);
    await sendJob(h, s);
    expect(await poolBalance(h.pool, s.shop)).toBe(8_125_800);
    expect(await entryCount(h, s.shop.shopId)).toBe(1);
  });

  it('a cancel returns nothing to the pool and its audit names no pool', async () => {
    const s = await offShop();
    const jobId = await sendJob(h, s);
    const res = await h.call('cancelJob', { jobId, version: await jobVersion(h, s, jobId), reason: 'Customer changed the design' }, { session: s.staff });
    expect(res).toEqual({ status: 200, body: { ok: true } });
    expect(await entryCount(h, s.shop.shopId)).toBe(0);
    expect((await jobAudits(h, s)).filter((a) => a.kind === 'job_cancelled')).toEqual([
      expect.objectContaining({ entity_id: jobId, after_value: expect.objectContaining({ returnedG: 0 }) }),
    ]);
    const summary = await h.pool.query<{ summary: string }>(`select summary from audit_entries where shop_id = $1 and kind = 'job_cancelled'`, [
      s.shop.shopId,
    ]);
    expect(summary.rows.map((r) => r.summary)).toEqual([`Job ${jobId} cancelled`]);
  });

  it('the owner opening, return and adjustment entries are refused with one sentence', async () => {
    const s = await offShop();
    const jobId = await sendJob(h, s);
    expect(await h.call('createOpeningEntry', { amountG: '812.5800', note: 'Safe count' }, { session: s.owner })).toEqual(SWITCHED_OFF);
    expect(await h.call('createReturnEntry', { jobId, amountG: '1.0000', note: 'Back' }, { session: s.owner })).toEqual(SWITCHED_OFF);
    expect(await h.call('createAdjustmentEntry', { adjustmentDeltaG: '1.0000', reason: 'Recount after audit' }, { session: s.owner })).toEqual(SWITCHED_OFF);
    expect(await entryCount(h, s.shop.shopId)).toBe(0);
  });

  it('a job sent while off and cancelled after the pool is turned on returns nothing it never drew', async () => {
    const s = await offShop(8_125_800);
    const jobId = await sendJob(h, s);
    await switchPool(h, s.shop.shopId, true);
    const res = await h.call('cancelJob', { jobId, version: await jobVersion(h, s, jobId), reason: 'Customer changed the design' }, { session: s.staff });
    expect(res).toEqual({ status: 200, body: { ok: true } });
    expect(await poolBalance(h.pool, s.shop)).toBe(8_125_800);
    expect(await entryCount(h, s.shop.shopId)).toBe(1);
  });

  it('turning the setting on in Shop settings brings the ledger back', async () => {
    const s = await offShop();
    const read = await h.call('readSettings', {}, { session: s.owner });
    const on = await h.call('setSetting', { key: 'metalPoolEnabled', value: true, version: read.body.version }, { session: s.owner });
    expect(on).toEqual({ status: 200, body: { ok: true } });
    expect(await h.call('createOpeningEntry', { amountG: '812.5800', note: 'Safe count' }, { session: s.owner })).toMatchObject({ status: 200 });
    await sendJob(h, s);
    expect(await poolBalance(h.pool, s.shop)).toBe(6_501_800);
  });
});

describeDb('metal pool switched off: owner scrap', () => {
  let h: StockOutHarness;

  beforeAll(async () => {
    h = await startScrapHarness();
    await switchPool(h, h.shop.shopId, false);
  });

  afterAll(async () => {
    await h?.close();
  });

  it('the piece and the request close; no gold is recovered and the pool is untouched', async () => {
    await parkedWithRequest(h, 'SR-101', 'TAG-7701');
    expect(await ownerScrapOn(h, 'SR-101')).toEqual({ status: 200, body: { ok: true } });
    expect(await recoveredEntries(h)).toEqual([]);
    expect(await poolUnits(h)).toBe(POOL_UNITS);
    expect(await scrapRows(h, 'TAG-7701')).toEqual([expect.objectContaining({ code: 'SR-101', status: 'scrapped', pool_entry_code: null })]);
    const audit = await auditOfKind(h, 'scrap_marked');
    expect(audit).toEqual([expect.objectContaining({ summary: 'TAG-7701 marked as scrap' })]);
  });

  it('a second decision on the same request is still refused', async () => {
    await parkedWithRequest(h, 'SR-102', 'TAG-7702');
    expect((await ownerScrapOn(h, 'SR-102')).status).toBe(200);
    expect((await ownerScrapOn(h, 'SR-102')).status).toBe(422);
  });
});
