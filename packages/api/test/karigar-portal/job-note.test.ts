/**
 * EP-20-S10a (server): Lakshmi's bench photo is an EP-09 attachment (job, bench) that the desk
 * lists, and Update Job Note stores her typed note, which the desk reads as `readJob.benchNote`.
 * Another karigar's job answers not_found; a handed-over or cancelled job is refused. Over the
 * production app (file storage in memory).
 */
import { JOB_MESSAGES, refusalFor } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { jpeg } from '../files/test-images.js';
import { type Harness, sessionCookie, startHarness } from '../support/api-harness.js';
import { addOtherKarigar, type JobShop, jobVersion, makeReady, newJobShop, sendJob } from '../karigar-jobs/job-api-helpers.js';

const NOTE = 'Kemp stones set deep as asked';
const refused = (message: string) => ({ status: 422, body: { code: 'rule_refused', message } });

describeDb('EP-20-S10a bench photo and typed note', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });

  const jobRow = async (s: JobShop, code: string) =>
    (await h.pool.query('select bench_note, version from karigar_jobs where shop_id = $1 and code = $2', [s.shop.shopId, code])).rows[0];
  const note = async (s: JobShop, code: string, benchNote: string, session = s.karigar) =>
    h.call('updateJobNote', { jobId: code, version: await jobVersion(h, s, code), benchNote }, { session });
  /** A job Lakshmi has accepted and started. */
  const onBenchJob = async (s: JobShop) => {
    const jobId = await sendJob(h, s);
    await h.call('acceptJob', { jobId, version: 1, confirmedDate: '2026-11-26' }, { session: s.karigar });
    await h.call('startJob', { jobId, version: 2 }, { session: s.karigar });
    return jobId;
  };

  it('S10a AC1: the bench photo Lakshmi uploads to her on_bench job is listed for the desk on the job', async () => {
    const s = await newJobShop(h);
    const jobId = await onBenchJob(s);
    const query = new URLSearchParams({ name: 'bench.jpg', purpose: 'image', ownerType: 'job', ownerId: jobId, role: 'bench' });
    const res = await fetch(`${h.base}/api/files?${query}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', cookie: sessionCookie(s.karigar) },
      body: await jpeg(800, 600),
    });
    const uploaded = (await res.json()) as Record<string, unknown>;
    expect(res.status, JSON.stringify(uploaded)).toBe(200);
    const listed = await h.call('listAttachments', { ownerType: 'job', ownerId: jobId }, { session: s.staff });
    expect(listed.status, JSON.stringify(listed.body)).toBe(200);
    expect(listed.body.items).toContainEqual(expect.objectContaining({ fileId: uploaded.id, ownerType: 'job', ownerId: jobId, role: 'bench' }));
  });

  it('S10a AC2: "Kemp stones set deep as asked" is stored as the bench note and the desk reads it on readJob', async () => {
    const s = await newJobShop(h);
    const jobId = await onBenchJob(s);
    expect(await note(s, jobId, `  ${NOTE}  `)).toEqual({ status: 200, body: { ok: true } });
    expect(await jobRow(s, jobId)).toMatchObject({ bench_note: NOTE, version: 4 });
    const desk = await h.call('readJob', { jobId }, { session: s.staff });
    expect(desk.status, JSON.stringify(desk.body)).toBe(200);
    expect(desk.body.job).toMatchObject({ id: jobId, benchNote: NOTE });
    const { rows } = await h.pool.query(
      `select entity_type, entity_id, actor_name, actor_role, before_value, after_value from audit_entries
        where shop_id = $1 and kind = 'job_note_updated'`,
      [s.shop.shopId],
    );
    expect(rows).toEqual([
      {
        entity_type: 'job',
        entity_id: jobId,
        actor_name: 'Lakshmi Devi',
        actor_role: 'karigar',
        before_value: { benchNote: null },
        after_value: { benchNote: NOTE },
      },
    ]);
  });

  it('S10a AC4: another karigar writing a note on Lakshmi’s job gets not_found and nothing changes', async () => {
    const s = await newJobShop(h);
    const vijay = await addOtherKarigar(h, s);
    const jobId = await onBenchJob(s);
    const before = await jobRow(s, jobId);
    expect(await note(s, jobId, NOTE, vijay.session)).toEqual({ status: 404, body: { code: 'not_found', message: `Job ${jobId} was not found.` } });
    expect(await jobRow(s, jobId)).toEqual(before);
  });

  it('S10a rule: a handed-over or cancelled job is refused, a stale version is a conflict, and the desk may not write the note', async () => {
    const s = await newJobShop(h);
    const handed = await sendJob(h, s);
    await makeReady(h, s, handed);
    expect((await h.call('handOver', { jobId: handed, version: await jobVersion(h, s, handed) }, { session: s.karigar })).status).toBe(200);
    expect(await note(s, handed, NOTE)).toEqual(refused(JOB_MESSAGES.handedOver));
    const cancelled = await sendJob(h, s);
    expect((await h.call('cancelJob', { jobId: cancelled, version: 1, reason: 'Customer changed the design' }, { session: s.staff })).status).toBe(200);
    expect(await note(s, cancelled, NOTE)).toEqual(refused(JOB_MESSAGES.cancelled));
    const jobId = await onBenchJob(s);
    const stale = await h.call('updateJobNote', { jobId, version: 2, benchNote: NOTE }, { session: s.karigar });
    expect(stale.status).toBe(409);
    expect(await note(s, jobId, NOTE, s.staff)).toEqual({ status: 403, body: { code: 'forbidden', message: refusalFor('updateJobNote') } });
    expect(await jobRow(s, jobId)).toMatchObject({ bench_note: null, version: 3 });
  });

  it('S10a rule: the note is at most 500 characters, and an empty note clears it', async () => {
    const s = await newJobShop(h);
    const jobId = await onBenchJob(s);
    const long = await note(s, jobId, 'x'.repeat(501));
    expect(long.status).toBe(400);
    expect(long.body).toMatchObject({ code: 'validation', field: 'benchNote' });
    expect((await note(s, jobId, NOTE)).status).toBe(200);
    expect((await note(s, jobId, '   ')).status).toBe(200);
    expect(await jobRow(s, jobId)).toMatchObject({ bench_note: null });
  });
});
