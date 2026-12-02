/**
 * EP-20-S3 (server): Read My Bench answers the signed-in karigar's open jobs (not handed over, not
 * cancelled), earliest agreed date first then by code, and the jobs handed over in the current
 * Asia/Kolkata calendar year. The harness clock is 21 Nov 2026, 15:30 in Asia/Kolkata.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { addDeskJob, addOtherKarigar, type JobShop, newJobShop } from '../karigar-jobs/job-api-helpers.js';
type BenchJob = { code: string; title: string | null; agreedDate: string | null; targetGrossG: string; targetNetG: string; status: string };
describeDb('EP-20-S3 the karigar bench', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });
  const bench = async (session: string) => {
    const res = await h.call('readMyBench', {}, { session });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body as { ok: true; jobs: BenchJob[]; finishedThisYear: number };
  };
  const handedOverAt = (s: JobShop, code: string, at: string) =>
    h.pool.query(`update karigar_jobs set status = 'handed_over', handed_over_at = $3 where shop_id = $1 and code = $2`, [
      s.shop.shopId,
      code,
      new Date(at),
    ]);
  it('S3 AC1: open jobs by agreed date (confirmed, else due), then code; handed over, cancelled and other karigars’ jobs left out', async () => {
    const s = await newJobShop(h);
    const vijay = await addOtherKarigar(h, s);
    await addDeskJob(h, s, { code: 'MO-2026-130', dueDate: '2026-11-30', title: 'Temple Haram' });
    await addDeskJob(h, s, { code: 'MO-2026-118', dueDate: '2026-11-21', title: 'Peacock Ruby Pendant', status: 'accepted' });
    await addDeskJob(h, s, { code: 'MO-2026-117', dueDate: '2026-12-05', confirmedDate: '2026-11-25', status: 'on_bench' });
    await addDeskJob(h, s, { code: 'MO-2026-116', dueDate: '2026-11-25', status: 'ready' });
    await addDeskJob(h, s, { code: 'MO-2026-110', dueDate: '2026-11-10', status: 'handed_over' });
    await addDeskJob(h, s, { code: 'MO-2026-111', dueDate: '2026-11-11', cancelled: true });
    await addDeskJob(h, s, { code: 'MO-2026-112', dueDate: '2026-11-12', karigarId: vijay.karigarId });
    await h.pool.query('update karigar_jobs set target_gross_units = 845000, target_net_units = 784000 where shop_id = $1 and code = $2', [
      s.shop.shopId,
      'MO-2026-130',
    ]);
    const { jobs } = await bench(s.karigar);
    expect(jobs.map((j) => [j.code, j.agreedDate])).toEqual([
      ['MO-2026-118', '2026-11-21'],
      ['MO-2026-116', '2026-11-25'],
      ['MO-2026-117', '2026-11-25'],
      ['MO-2026-130', '2026-11-30'],
    ]);
    expect(jobs[0]).toMatchObject({ title: 'Peacock Ruby Pendant', status: 'accepted' });
    expect(jobs[3]).toMatchObject({ title: 'Temple Haram', targetGrossG: '84.5000', targetNetG: '78.4000' });
  });
  it('S3 AC4: no open jobs is an empty bench with the jobs handed over this Asia/Kolkata year', async () => {
    const s = await newJobShop(h);
    const vijay = await addOtherKarigar(h, s);
    await addDeskJob(h, s, { code: 'MO-2026-201', dueDate: '2026-11-10' });
    await addDeskJob(h, s, { code: 'MO-2026-202', dueDate: '2026-11-10' });
    await addDeskJob(h, s, { code: 'MO-2026-203', dueDate: '2026-11-10' });
    await addDeskJob(h, s, { code: 'MO-2026-204', dueDate: '2026-11-10', karigarId: vijay.karigarId });
    // 1 Jan 2026 00:00 in Asia/Kolkata counts; one minute before it is last year.
    await handedOverAt(s, 'MO-2026-201', '2026-01-01T00:00:00+05:30');
    await handedOverAt(s, 'MO-2026-202', '2025-12-31T23:59:00+05:30');
    await handedOverAt(s, 'MO-2026-203', '2026-11-20T12:00:00+05:30');
    await handedOverAt(s, 'MO-2026-204', '2026-11-20T12:00:00+05:30');
    expect(await bench(s.karigar)).toEqual({ ok: true, jobs: [], finishedThisYear: 2 });
    expect(await bench(vijay.session)).toEqual({ ok: true, jobs: [], finishedThisYear: 1 });
  });
  it('S3 AC5: a bench of 20 jobs reads in under 2 seconds', async () => {
    const s = await newJobShop(h);
    for (let i = 0; i < 20; i++) {
      await addDeskJob(h, s, { code: `MO-2026-${300 + i}`, dueDate: `2026-12-${String(1 + i).padStart(2, '0')}` });
    }
    const t0 = Date.now();
    const { jobs } = await bench(s.karigar);
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(jobs).toHaveLength(20);
    expect(jobs[0].code).toBe('MO-2026-300');
  });
});
