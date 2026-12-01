/**
 * The overdue summary for Decisions (EP-19-S10): the count of open jobs past their agreed date
 * and, worst first, the karigar, days over and whether today's reminder went out; nothing when no
 * job is late; a karigar refused. The harness clock is 21 Nov 2026 in Asia/Kolkata.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { addDeskJob, addNamedKarigar, type JobShop, newJobShop } from './job-api-helpers.js';

/** 00:05 Asia/Kolkata on 21 and 20 Nov 2026: the daily reminder run. */
const TODAY_RUN = '2026-11-20T18:35:00Z';
const YESTERDAY_RUN = '2026-11-19T18:35:00Z';

describeDb('EP-19-S10 overdue jobs on Decisions', () => {
  let h: Harness;

  beforeAll(async () => {
    h = await startHarness({ production: true });
  });

  afterAll(async () => {
    await h?.close();
  });

  const overdue = (s: JobShop, session = s.owner) => h.call('readOverdueJobs', {}, { session });

  it('AC1: Mahesh Soni 3 days over and Lakshmi Devi 1 day over, both reminded automatically', async () => {
    const s = await newJobShop(h);
    const mahesh = await addNamedKarigar(h, s, 'KG-02', 'Mahesh Soni');
    await addDeskJob(h, s, { code: 'MO-2026-118', status: 'accepted', dueDate: '2026-11-20', remindedAt: TODAY_RUN });
    await addDeskJob(h, s, { code: 'MO-2026-121', karigarId: mahesh, status: 'on_bench', dueDate: '2026-11-18', remindedAt: TODAY_RUN });
    await addDeskJob(h, s, { code: 'MO-2026-119', status: 'sent', dueDate: '2026-11-28' });
    expect(await overdue(s)).toEqual({
      status: 200,
      body: {
        ok: true,
        count: 2,
        jobs: [
          { id: 'MO-2026-121', karigar: { id: 'KG-02', name: 'Mahesh Soni' }, overdueDays: 3, reminded: true },
          { id: 'MO-2026-118', karigar: { id: 'KG-LD', name: 'Lakshmi Devi' }, overdueDays: 1, reminded: true },
        ],
      },
    });
  });

  it('AC1 rule: a reminder from an earlier day is not "reminded"; staff read the summary too', async () => {
    const s = await newJobShop(h);
    await addDeskJob(h, s, { code: 'MO-2026-131', dueDate: '2026-11-18', remindedAt: YESTERDAY_RUN });
    await addDeskJob(h, s, { code: 'MO-2026-132', dueDate: '2026-11-19' });
    const res = await overdue(s, s.staff);
    expect(res.status).toBe(200);
    expect(res.body.jobs).toEqual([
      expect.objectContaining({ id: 'MO-2026-131', overdueDays: 3, reminded: false }),
      expect.objectContaining({ id: 'MO-2026-132', overdueDays: 2, reminded: false }),
    ]);
  });

  it('AC4: with no job past its agreed date the summary is empty; handed-over and cancelled jobs never count', async () => {
    const s = await newJobShop(h);
    await addDeskJob(h, s, { code: 'MO-2026-141', dueDate: '2026-11-21' });
    await addDeskJob(h, s, { code: 'MO-2026-142', status: 'handed_over', dueDate: '2026-11-10' });
    await addDeskJob(h, s, { code: 'MO-2026-143', dueDate: '2026-11-10', cancelled: true });
    expect(await overdue(s)).toEqual({ status: 200, body: { ok: true, count: 0, jobs: [] } });
  });

  it('AC5: a karigar calling the summary is refused', async () => {
    const s = await newJobShop(h);
    expect(await overdue(s, s.karigar)).toEqual({
      status: 403,
      body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' },
    });
  });
});
