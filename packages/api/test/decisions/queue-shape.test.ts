/**
 * EP-32-S1: Read Owner exception queue, the one call that builds the owner's cards: the shape of
 * a card, the counts, the order, a problem parcel appearing once, a matching parcel never.
 */
import { OWNER_ACTION_ROUTES, OWNER_QUEUE_KINDS } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addReleasedParcel, stoppedParcel } from '../match-gate/match-gate-helpers.js';
import { addHandedParcel } from '../parcels/parcel-test-helpers.js';
import { SERVER_NOW, type Harness } from '../support/api-harness.js';
import {
  addInStock,
  addJob,
  addLakshmi,
  addLateLead,
  addParcelProblem,
  addScrapRequest,
  addStoppedParcel,
  badgesOf,
  type DecisionsShop,
  hoursBefore,
  newDecisionsShop,
  proposeEdit,
  queueOf,
  raised,
  startDecisionsHarness,
} from './decisions-test-helpers.js';

describeDb('EP-32-S1 the owner exception queue', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startDecisionsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  /** The worked day of S1 AC1: one mismatch, PR-xxx on a job, 2 edits, 1 scrap request, 2 late leads, 2 late jobs. */
  async function workedDay(): Promise<{ s: DecisionsShop; problem: string }> {
    const s = await newDecisionsShop(h);
    await stoppedParcel(h, s);
    await addJob(h, s, { code: 'MO-2026-118', dueDate: '2026-11-21' });
    const problem = await raised(h, s.karigar, 'job', 'MO-2026-118', 'Two kemp stones cracked while setting.');
    await addInStock(h, s, 'TAG-8841');
    await addInStock(h, s, 'TAG-9012');
    await h.pool.query(`update pieces set stone_count = 4 where shop_id = $1 and tag_no = 'TAG-9012'`, [s.shop.shopId]);
    await proposeEdit(h, s.staff, 'TAG-8841', 'grossG', '48.6100');
    await proposeEdit(h, s.deepak, 'TAG-9012', 'stoneCount', '5');
    await addScrapRequest(h, s, await addInStock(h, s, 'TAG-7001', { name: 'Temple Nakshi Haram', inStockDaysAgo: 108, grossUnits: 784_000, stoneUnits: 0 }));
    await addLateLead(h, s, 'LD-2026-301', 'Sharma wedding enquiry', 11);
    await addLateLead(h, s, 'LD-2026-302', 'bulk chain order from Erode', 9);
    await addJob(h, s, { code: 'MO-2026-120', dueDate: '2026-11-18', remindedAt: SERVER_NOW });
    await addJob(h, s, { code: 'MO-2026-121', dueDate: '2026-11-20', remindedAt: SERVER_NOW, karigarId: await addLakshmi(h, s) });
    return { s, problem };
  }

  it('AC1: one response holds 4 blocking and 2 late cards, with the counts and the total', async () => {
    const { s } = await workedDay();
    const q = await queueOf(h, s);
    expect(q.cards.filter((c) => c.block === 'blocking')).toHaveLength(4);
    expect(q.cards.filter((c) => c.block === 'late')).toHaveLength(2);
    expect({ blockingCount: q.blockingCount, lateCount: q.lateCount, total: q.total }).toEqual({ blockingCount: 4, lateCount: 2, total: 6 });
    // Reading 1: mismatch, problem, edits, scrap, then late leads, overdue jobs.
    expect(q.cards.map((c) => c.kind)).toEqual(['parcel_mismatch', 'problem', 'edits', 'scrap', 'late_leads', 'overdue_jobs']);
  });

  it('AC2: every card has a key, kind, block, title, detail and an action with a label and a known route', async () => {
    const { s, problem } = await workedDay();
    const q = await queueOf(h, s);
    for (const card of q.cards) {
      expect(card.key).toBeTruthy();
      expect(OWNER_QUEUE_KINDS).toContain(card.kind);
      expect(['blocking', 'late']).toContain(card.block);
      expect(card.title).toBeTruthy();
      expect(card.detail).toBeTruthy();
      expect(card.action.label).toBeTruthy();
      expect(OWNER_ACTION_ROUTES).toContain(card.action.route);
    }
    expect(q.cards.map((c) => c.key)).toEqual(['BATCH-2026-044', problem, 'edits', 'scrap', 'late_leads', 'overdue_jobs']);
    // problemId is set on the problem card only.
    expect(q.cards.filter((c) => c.problemId !== null).map((c) => c.problemId)).toEqual([problem]);
  });

  it('AC3: a stopped parcel with an open raised problem appears once, as a problem card', async () => {
    const s = await newDecisionsShop(h);
    const id = await addStoppedParcel(h, s, 'BATCH-2026-045', { stoppedAt: hoursBefore(2) });
    await addParcelProblem(h, s, id, { code: 'PR-045', byName: 'Deepak Rao', text: 'Stone cracked on one piece.' });
    const q = await queueOf(h, s);
    expect(q.cards.map((c) => [c.kind, c.key])).toEqual([['problem', 'PR-045']]);
    expect(q.cards[0].title).toBe('Deepak Rao stopped BATCH-2026-045');
    expect(q.total).toBe(1);
  });

  it('AC4: a parcel that matched and was released by staff has no card, and neither has an open exact one', async () => {
    const s = await newDecisionsShop(h);
    await addReleasedParcel(h, s, 'BATCH-2026-046', 0, hoursBefore(5));
    await addHandedParcel(h, s, 'BATCH-2026-047');
    const q = await queueOf(h, s);
    expect(q).toMatchObject({ cards: [], blockingCount: 0, lateCount: 0, total: 0 });
  });

  it('counts each mismatch and each problem 1 and the other four cards 1 however many rows they hold', async () => {
    const s = await newDecisionsShop(h);
    await addStoppedParcel(h, s, 'BATCH-2026-051', { stoppedAt: hoursBefore(3) });
    await addStoppedParcel(h, s, 'BATCH-2026-052', { stoppedAt: hoursBefore(4) });
    for (const tag of ['TAG-1', 'TAG-2', 'TAG-3']) {
      await addScrapRequest(h, s, await addInStock(h, s, tag), { code: `SR-${tag}` });
    }
    const q = await queueOf(h, s);
    // Oldest stop first (reading 1), then the one scrap card.
    expect(q.cards.map((c) => c.key)).toEqual(['BATCH-2026-052', 'BATCH-2026-051', 'scrap']);
    expect(q.blockingCount).toBe(3);
    expect(q.cards[2].title).toBe('3 pieces to be marked as scrap');
  });

  it('is scoped to the caller\'s shop', async () => {
    const mine = await newDecisionsShop(h);
    const other = await newDecisionsShop(h, 'Another shop');
    await addStoppedParcel(h, other, 'BATCH-2026-060', { stoppedAt: hoursBefore(1) });
    await addLateLead(h, other, 'LD-2026-360', 'Not mine', 20);
    expect((await queueOf(h, mine)).total).toBe(0);
    expect((await queueOf(h, other)).total).toBe(2);
    expect((await badgesOf(h, other)).decisions).toBe(2);
  });
});
