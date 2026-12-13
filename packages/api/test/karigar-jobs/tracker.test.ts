/**
 * The job tracker (EP-19-S8): open jobs in their status lanes, the late ones again in the Overdue
 * lane, worst first; a filter by karigar; handed-over and cancelled jobs left out; 500 open jobs
 * read in under 2 seconds; a karigar refused. The harness clock is 21 Nov 2026 in Asia/Kolkata.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { addDeskJob, addNamedKarigar, type JobShop, newJobShop, shopMidnight } from './job-api-helpers.js';

describeDb('EP-19-S8 the job tracker with an overdue lane', () => {
  let h: Harness;
  let s: JobShop;
  let vijayId: string;

  beforeAll(async () => {
    h = await startHarness({ production: true });
    s = await newJobShop(h);
    const maheshId = await addNamedKarigar(h, s, 'KG-02', 'Mahesh Soni');
    vijayId = await addNamedKarigar(h, s, 'KG-04', 'Vijay Kumar');
    // 7 open jobs; MO-2026-121 is 3 days over (agreed 18 Nov), MO-2026-118 1 day over (agreed 20 Nov).
    await addDeskJob(h, s, { code: 'MO-2026-118', status: 'accepted', dueDate: '2026-11-19', confirmedDate: '2026-11-20' });
    await addDeskJob(h, s, { code: 'MO-2026-119', status: 'sent', dueDate: '2026-11-28' });
    await addDeskJob(h, s, { code: 'MO-2026-120', status: 'ready', dueDate: '2026-11-25' });
    await addDeskJob(h, s, { code: 'MO-2026-121', karigarId: maheshId, status: 'on_bench', dueDate: '2026-11-18' });
    await addDeskJob(h, s, { code: 'MO-2026-122', karigarId: vijayId, status: 'sent', dueDate: '2026-11-30' });
    await addDeskJob(h, s, { code: 'MO-2026-123', karigarId: vijayId, status: 'on_bench', dueDate: '2026-11-21', stopped: true });
    await addDeskJob(h, s, { code: 'MO-2026-124', karigarId: vijayId, status: 'accepted', dueDate: '2026-11-27' });
    // Not open: handed over (late), and cancelled (late).
    await addDeskJob(h, s, { code: 'MO-2026-125', status: 'handed_over', dueDate: '2026-11-10' });
    await addDeskJob(h, s, { code: 'MO-2026-126', karigarId: vijayId, status: 'sent', dueDate: '2026-11-12', cancelled: true });
  });

  afterAll(async () => {
    await h?.close();
  });

  type Card = { id: string; [key: string]: unknown };
  type Tracker = { lanes: Record<'sent' | 'accepted' | 'on_bench' | 'ready', Card[]>; overdue: Card[]; total: number };
  const tracker = (body: Record<string, unknown> = {}, session = s.staff) => h.call('readJobTracker', body, { session });
  const ids = (cards: Card[]) => cards.map((c) => c.id);

  it('AC1: each open job is in its status lane; the Overdue lane lists Mahesh Soni 3 days over, then Lakshmi Devi 1 day over', async () => {
    const res = await tracker();
    expect(res.status).toBe(200);
    const { lanes, overdue, total } = res.body as unknown as Tracker;
    expect(total).toBe(7);
    expect(ids(lanes.sent)).toEqual(['MO-2026-119', 'MO-2026-122']);
    expect(ids(lanes.accepted)).toEqual(['MO-2026-118', 'MO-2026-124']);
    expect(ids(lanes.on_bench)).toEqual(['MO-2026-121', 'MO-2026-123']);
    expect(ids(lanes.ready)).toEqual(['MO-2026-120']);
    expect(overdue).toEqual([
      {
        id: 'MO-2026-121',
        title: 'Job MO-2026-121',
        karigar: { id: 'KG-02', name: 'Mahesh Soni' },
        qty: 1,
        status: 'on_bench',
        agreedDate: '2026-11-18',
        overdueDays: 3,
        stopped: false,
        version: 1,
        leadId: null,
      },
      expect.objectContaining({ id: 'MO-2026-118', karigar: { id: 'KG-LD', name: 'Lakshmi Devi' }, agreedDate: '2026-11-20', overdueDays: 1 }),
    ]);
    // A late job also stays in its status lane, with the same card.
    expect(lanes.on_bench[0]).toEqual(overdue[0]);
    // Due today is not late; a stopped job shows its flag.
    expect(lanes.on_bench[1]).toMatchObject({ id: 'MO-2026-123', overdueDays: 0, stopped: true });
  });

  it('AC2: the filter by Vijay Kumar · KG-04 shows only KG-04 jobs in every lane', async () => {
    const res = await tracker({ karigarId: 'KG-04' });
    expect(res.status).toBe(200);
    const { lanes, overdue, total } = res.body as unknown as Tracker;
    expect(total).toBe(3);
    expect(ids(lanes.sent)).toEqual(['MO-2026-122']);
    expect(ids(lanes.accepted)).toEqual(['MO-2026-124']);
    expect(ids(lanes.on_bench)).toEqual(['MO-2026-123']);
    expect(lanes.ready).toEqual([]);
    expect(overdue).toEqual([]);
  });

  it('AC2 rule: an unknown karigar in the filter is a validation on karigarId', async () => {
    expect(await tracker({ karigarId: 'KG-404' })).toEqual({
      status: 400,
      body: { code: 'validation', field: 'karigarId', message: 'Say which karigar it came from.' },
    });
  });

  it('AC3: handed-over and cancelled jobs are in no lane', async () => {
    const body = (await tracker()).body as unknown as Tracker;
    const shown = [...Object.values(body.lanes).flat(), ...body.overdue].map((c) => c.id);
    expect(shown).not.toContain('MO-2026-125');
    expect(shown).not.toContain('MO-2026-126');
  });

  it('AC4: 500 open jobs read in under 2 seconds', async () => {
    const big = await newJobShop(h);
    await h.pool.query(
      `insert into karigar_jobs (shop_id, code, karigar_id, title, qty, status, sent_at, due_date,
         target_gross_units, target_net_units, tolerance_units, gold_issued_units)
       select $1, 'MO-2026-' || lpad(n::text, 4, '0'), $2, 'Haram ' || n, 1,
              (array['sent', 'accepted', 'on_bench', 'ready'])[1 + n % 4], $3, $4::timestamptz + (n % 20 - 10) * interval '1 day',
              100000, 90000, 500, 100000
         from generate_series(1, 500) n`,
      [big.shop.shopId, big.karigarId, new Date('2026-11-01T05:00:00Z'), shopMidnight('2026-11-21')],
    );
    const started = performance.now();
    const res = await h.call('readJobTracker', {}, { session: big.staff });
    const elapsed = performance.now() - started;
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(500);
    expect((res.body.overdue as unknown[]).length).toBe(250);
    expect(elapsed).toBeLessThan(2_000);
  });

  it('AC5: a karigar calling the tracker is refused', async () => {
    expect(await tracker({}, s.karigar)).toEqual({
      status: 403,
      body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' },
    });
  });
});
