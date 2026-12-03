/**
 * EP-32-S6: the two "running late" cards: leads past their SLA (clock hours, decided A2) and jobs
 * past their agreed date, with the SLA read from the shop's settings.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import type { Harness } from '../support/api-harness.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { addJob, addLakshmi, addLateLead, newDecisionsShop, queueOf, startDecisionsHarness } from './decisions-test-helpers.js';

describeDb('EP-32-S6 late leads and overdue jobs under Running late', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startDecisionsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  it('AC1: two leads past 8 hours read "over 8 hours" with each lead\'s hours, oldest first, and "See leads"', async () => {
    const s = await newDecisionsShop(h);
    await addLateLead(h, s, 'LD-2026-302', 'bulk chain order from Erode', 9);
    await addLateLead(h, s, 'LD-2026-301', 'Sharma wedding enquiry', 11);
    await addLateLead(h, s, 'LD-2026-303', 'Fresh enquiry', 2);
    const q = await queueOf(h, s);
    expect(q.cards).toHaveLength(1);
    expect(q.cards[0]).toMatchObject({
      key: 'late_leads',
      kind: 'late_leads',
      block: 'late',
      title: '2 leads nobody has opened for over 8 hours',
      detail: 'Sharma wedding enquiry (11 h) · bulk chain order from Erode (9 h)',
      action: { label: 'See leads', route: 'leads', params: {} },
    });
  });

  it('AC1: converted and lost leads are never listed', async () => {
    const s = await newDecisionsShop(h);
    await addLateLead(h, s, 'LD-2026-310', 'Converted already', 30, 'converted');
    await addLateLead(h, s, 'LD-2026-311', 'Lost already', 30, 'lost');
    expect(await queueOf(h, s)).toMatchObject({ cards: [], total: 0 });
  });

  it('AC2: two jobs past their date read "Mahesh Soni 3 days over · Lakshmi Devi 1 day over · both reminded automatically"', async () => {
    const s = await newDecisionsShop(h);
    await addJob(h, s, { code: 'MO-2026-120', dueDate: '2026-11-18', remindedAt: SERVER_NOW });
    await addJob(h, s, { code: 'MO-2026-121', dueDate: '2026-11-20', remindedAt: SERVER_NOW, karigarId: await addLakshmi(h, s) });
    const q = await queueOf(h, s);
    expect(q.cards).toHaveLength(1);
    expect(q.cards[0]).toMatchObject({
      key: 'overdue_jobs',
      kind: 'overdue_jobs',
      block: 'late',
      title: '2 karigar jobs past their agreed date',
      detail: 'Mahesh Soni 3 days over · Lakshmi Devi 1 day over · both reminded automatically',
      action: { label: 'See tracker', route: 'job-tracker', params: {} },
    });
  });

  it('AC2: a job not reminded today says nothing about a reminder', async () => {
    const s = await newDecisionsShop(h);
    await addJob(h, s, { code: 'MO-2026-120', dueDate: '2026-11-20' });
    const [card] = (await queueOf(h, s)).cards;
    expect(card.title).toBe('1 karigar job past its agreed date');
    expect(card.detail).toBe('Mahesh Soni 1 day over');
  });

  it('AC3: the confirmed date counts before the due date: 17 November confirmed, 14 November due, 21 November today is 4 days over', async () => {
    const s = await newDecisionsShop(h);
    await addJob(h, s, { code: 'MO-2026-122', dueDate: '2026-11-14', confirmedDate: '2026-11-17' });
    expect((await queueOf(h, s)).cards[0].detail).toBe('Mahesh Soni 4 days over');
  });

  it('AC2: a job that is handed over, or not yet past its date, is not listed', async () => {
    const s = await newDecisionsShop(h);
    await addJob(h, s, { code: 'MO-2026-130', dueDate: '2026-11-10', status: 'handed_over' });
    await addJob(h, s, { code: 'MO-2026-131', dueDate: '2026-11-21' });
    await addJob(h, s, { code: 'MO-2026-132', dueDate: '2026-11-30' });
    expect((await queueOf(h, s)).cards).toEqual([]);
  });

  it('AC4: the owner changes the SLA from 8 to 6 hours and a lead waiting 7 hours is listed under "over 6 hours"', async () => {
    const s = await newDecisionsShop(h);
    await addLateLead(h, s, 'LD-2026-320', 'Seven hour lead', 7);
    expect((await queueOf(h, s)).cards).toEqual([]);
    const { rows } = await h.pool.query<{ version: number }>('select version from settings where shop_id = $1', [s.shop.shopId]);
    const saved = await h.call('setSetting', { key: 'leadSlaHours', value: 6, version: rows[0].version }, { session: s.owner });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const q = await queueOf(h, s);
    expect(q.cards).toHaveLength(1);
    expect(q.cards[0].title).toBe('1 lead nobody has opened for over 6 hours');
    expect(q.cards[0].detail).toBe('Seven hour lead (7 h)');
  });

  it('AC5: nothing late means no card, "RUNNING LATE · 0"', async () => {
    const s = await newDecisionsShop(h);
    await addLateLead(h, s, 'LD-2026-330', 'Just arrived', 1);
    const q = await queueOf(h, s);
    expect(q).toMatchObject({ cards: [], lateCount: 0 });
  });

  it('each late card counts 1 in lateCount however many rows it holds', async () => {
    const s = await newDecisionsShop(h);
    for (const [i, hours] of [9, 10, 11].entries()) await addLateLead(h, s, `LD-2026-34${i}`, `Lead ${i}`, hours);
    await addJob(h, s, { code: 'MO-2026-140', dueDate: '2026-11-18' });
    await addJob(h, s, { code: 'MO-2026-141', dueDate: '2026-11-19' });
    const q = await queueOf(h, s);
    expect(q.cards.map((c) => c.kind)).toEqual(['late_leads', 'overdue_jobs']);
    expect({ blockingCount: q.blockingCount, lateCount: q.lateCount, total: q.total }).toEqual({ blockingCount: 0, lateCount: 2, total: 2 });
  });
});
