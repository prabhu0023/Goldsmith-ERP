/**
 * A sent job as the karigar and the desk read it (EP-19-S5): the karigar sees their own job with
 * the brief, targets, tolerance and dates and no customer, lead or money field; another karigar
 * gets not_found; reference images are readable only through the karigar's own job.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addStoredFile, describeDb } from '../db/db-test-helpers.js';
import { FORBIDDEN_KEY, keysOf } from '../karigars/karigar-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { addOtherKarigar, type JobShop, jobVersion, newJobShop, sendJob } from './job-api-helpers.js';

describeDb('EP-19-S5 the karigar receives the sent job', () => {
  let h: Harness;
  let s: JobShop;
  let vijay: { karigarId: string; session: string };
  let jobId: string;
  beforeAll(async () => {
    h = await startHarness({ production: true });
    s = await newJobShop(h);
    vijay = await addOtherKarigar(h, s);
    const fileId = await addStoredFile(h.pool, s.shop, 'FILE-2026-00911');
    await h.pool.query('update stored_files set uploaded_by = $2 where id = $1', [fileId, s.staffId]);
    jobId = await sendJob(h, s, { referenceImageFileIds: ['FILE-2026-00911'] });
    // A customer and a lead in the shop that must never reach the karigar.
    await h.pool.query(`insert into leads (shop_id, code, source, state) values ($1, 'LD-2026-911', 'counter', 'opened')`, [s.shop.shopId]);
    await addStoredFile(h.pool, s.shop, 'FILE-2026-00912');
  });
  afterAll(async () => {
    await h?.close();
  });

  it('AC1: Lakshmi lists her jobs and finds the job in sent with its title, quantity, purity, targets, tolerance, due date and brief', async () => {
    const res = await h.call('listMyJobs', {}, { session: s.karigar });
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([
      {
        code: jobId,
        title: 'Chettinad long haram',
        style: 'Chettinad haram',
        qty: 2,
        purity: '22K',
        status: 'sent',
        dueDate: '2026-11-28',
        confirmedDate: null,
        stopped: false,
        cancelledAt: null,
        referenceImageKey: 'FILE-2026-00911',
        brief: 'Chettinad long haram, Goddess Lakshmi centre',
        targetGrossG: '80.0000',
        targetNetG: '72.0000',
        toleranceG: '0.5000',
        agreedDate: '2026-11-28',
        overdueDays: 0,
        benchNote: null,
        version: 1,
      },
    ]);
  });

  it('AC2: the payload has no customer, lead, price or other karigar field', async () => {
    const list = await h.call('listMyJobs', {}, { session: s.karigar });
    const one = await h.call('readMyJob', { jobId }, { session: s.karigar });
    for (const body of [list.body, one.body]) {
      expect(keysOf(body).filter((k) => FORBIDDEN_KEY.test(k))).toEqual([]);
      const text = JSON.stringify(body);
      for (const leak of ['LD-2026-911', 'lead', 'customer', 'Vijay', 'KG-VK', 'goldIssued', '162.4000']) expect(text, leak).not.toContain(leak);
    }
  });

  it('AC3: Vijay Kumar asking for her job gets not_found', async () => {
    expect(await h.call('readMyJob', { jobId }, { session: vijay.session })).toEqual({
      status: 404,
      body: { code: 'not_found', message: `Job ${jobId} was not found.` },
    });
    expect((await h.call('listMyJobs', {}, { session: vijay.session })).body.items).toEqual([]);
  });

  it("AC5: Lakshmi gets a link to her job's reference image, not to another file; Vijay gets none", async () => {
    const own = await h.call('readFileLinks', { files: [{ fileId: 'FILE-2026-00911', size: 'display' }] }, { session: s.karigar });
    expect(own.status, JSON.stringify(own.body)).toBe(200);
    const other = await h.call('readFileLinks', { files: [{ fileId: 'FILE-2026-00912', size: 'display' }] }, { session: s.karigar });
    expect(other.status).toBe(404);
    const theirs = await h.call('readFileLinks', { files: [{ fileId: 'FILE-2026-00911', size: 'display' }] }, { session: vijay.session });
    expect(theirs.status).toBe(404);
  });

  it('a cancelled job reaches Lakshmi marked cancelled, in her list and by its code', async () => {
    const c = await newJobShop(h);
    const cancelled = await sendJob(h, c);
    const res = await h.call('cancelJob', { jobId: cancelled, version: await jobVersion(h, c, cancelled), reason: 'Customer called off' }, { session: c.staff });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const list = await h.call('listMyJobs', {}, { session: c.karigar });
    expect(list.body.items).toEqual([expect.objectContaining({ code: cancelled, status: 'sent', cancelledAt: '2026-11-21T10:00:00.000Z', overdueDays: 0 })]);
    const one = await h.call('readMyJob', { jobId: cancelled }, { session: c.karigar });
    expect(one.body.job).toMatchObject({ code: cancelled, cancelledAt: '2026-11-21T10:00:00.000Z' });
  });
  it('desk: staff read the job with the karigar, the allowance and the figures as gram strings, and no money field', async () => {
    const res = await h.call('readJob', { jobId }, { session: s.staff });
    expect(res).toEqual({
      status: 200,
      body: {
        ok: true,
        job: {
          id: jobId,
          orderCopyId: 'OC-2026-001',
          title: 'Chettinad long haram',
          style: 'Chettinad haram',
          qty: 2,
          purity: '22K',
          karigar: { id: 'KG-LD', name: 'Lakshmi Devi' },
          status: 'sent',
          stopped: false,
          sentAt: '2026-11-21T10:00:00.000Z',
          dueDate: '2026-11-28',
          confirmedDate: null,
          agreedDate: '2026-11-28',
          overdueDays: 0,
          targetGrossG: '80.0000',
          targetNetG: '72.0000',
          toleranceG: '0.5000',
          goldIssuedG: '162.4000',
          allowanceBp: 70,
          brief: 'Chettinad long haram, Goddess Lakshmi centre',
          referenceImageFileIds: ['FILE-2026-00911'],
          benchNote: null,
          designId: null,
          cancelledAt: null,
          settledAt: null,
          version: 1,
        },
      },
    });
    expect(keysOf(res.body).filter((k) => FORBIDDEN_KEY.test(k) || /lead|customer/i.test(k))).toEqual([]);
  });

  it('desk: a karigar is refused readJob, and an unknown job is not_found', async () => {
    expect((await h.call('readJob', { jobId }, { session: s.karigar })).status).toBe(403);
    expect(await h.call('readJob', { jobId: 'MO-2026-999' }, { session: s.owner })).toEqual({
      status: 404,
      body: { code: 'not_found', message: 'Job MO-2026-999 was not found.' },
    });
  });
});
