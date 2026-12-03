/**
 * EP-32-S4: the problem cards of the owner's queue: who stopped what, their words, when, the
 * action that opens the target, and the card going once the problem is cleared.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addHandedParcel } from '../parcels/parcel-test-helpers.js';
import type { Harness } from '../support/api-harness.js';
import { addInStock, addJob, badgesOf, newDecisionsShop, queueOf, raised, startDecisionsHarness } from './decisions-test-helpers.js';

describeDb('EP-32-S4 raised problems and clearing them from the card', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startDecisionsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  const TEXT = 'Two kemp stones cracked while setting. I need a replacement before I can finish.';

  it('AC1: a karigar\'s stop on his own job reads like the mockup, with his words in quotes and "due today"', async () => {
    const s = await newDecisionsShop(h);
    await addJob(h, s, { code: 'MO-2026-118', dueDate: '2026-11-21' });
    const code = await raised(h, s.karigar, 'job', 'MO-2026-118', TEXT);
    // 08:40 Asia/Kolkata on the day.
    await h.pool.query(`update problems set raised_at = '2026-11-21T03:10:00Z' where shop_id = $1 and code = $2`, [s.shop.shopId, code]);
    const [card] = (await queueOf(h, s)).cards;
    expect(card).toMatchObject({
      key: code,
      kind: 'problem',
      block: 'blocking',
      title: 'Mahesh Soni stopped his own job MO-2026-118',
      detail: `"${TEXT}"`,
      note: 'Raised from the bench 08:40 · due today · a karigar can stop the line too',
      problemId: code,
    });
  });

  it('AC1: the confirmed date, not the due date, decides "due today"; another day adds nothing', async () => {
    const s = await newDecisionsShop(h);
    await addJob(h, s, { code: 'MO-2026-118', dueDate: '2026-11-25', confirmedDate: '2026-11-21' });
    await addJob(h, s, { code: 'MO-2026-119', dueDate: '2026-11-21', confirmedDate: '2026-11-28' });
    const first = await raised(h, s.karigar, 'job', 'MO-2026-118', TEXT);
    const second = await raised(h, s.karigar, 'job', 'MO-2026-119', TEXT);
    const cards = (await queueOf(h, s)).cards;
    expect(cards.find((c) => c.key === first)?.note).toContain(' · due today');
    expect(cards.find((c) => c.key === second)?.note).not.toContain('due today');
  });

  it('AC2: staff stopping a parcel reads "Deepak Rao stopped parcel" with no mismatch card for it', async () => {
    const s = await newDecisionsShop(h);
    await addHandedParcel(h, s, 'BATCH-2026-045');
    const code = await raised(h, s.deepak, 'parcel', 'BATCH-2026-045', 'Hallmark stamp does not match the HUID');
    const q = await queueOf(h, s);
    expect(q.cards).toHaveLength(1);
    expect(q.cards[0]).toMatchObject({
      key: code,
      kind: 'problem',
      title: 'Deepak Rao stopped BATCH-2026-045',
      detail: '"Hallmark stamp does not match the HUID"',
    });
    expect(q.cards[0].note).toMatch(/^Raised \d\d:\d\d$/);
  });

  it('AC5: the action opens parcel-clear for a parcel, stock for a piece and karigars for a job', async () => {
    const s = await newDecisionsShop(h);
    await addHandedParcel(h, s, 'BATCH-2026-045');
    await addInStock(h, s, 'TAG-8802');
    await addJob(h, s, { code: 'MO-2026-118', dueDate: '2026-11-30' });
    await raised(h, s.staff, 'parcel', 'BATCH-2026-045');
    await raised(h, s.staff, 'piece', 'TAG-8802');
    await raised(h, s.karigar, 'job', 'MO-2026-118');
    const actions = (await queueOf(h, s)).cards.map((c) => c.action);
    expect(actions).toEqual([
      { label: 'Open it', route: 'parcel-clear', params: { parcelId: 'BATCH-2026-045' } },
      { label: 'Open it', route: 'stock', params: { pieceId: 'TAG-8802' } },
      { label: 'Open it', route: 'karigars', params: { karigarId: 'KG-02' } },
    ]);
  });

  it('oldest raised first, each problem counting 1', async () => {
    const s = await newDecisionsShop(h);
    await addInStock(h, s, 'TAG-1');
    await addInStock(h, s, 'TAG-2');
    const later = await raised(h, s.staff, 'piece', 'TAG-1');
    const earlier = await raised(h, s.deepak, 'piece', 'TAG-2');
    await h.pool.query(`update problems set raised_at = raised_at - interval '1 hour' where shop_id = $1 and code = $2`, [s.shop.shopId, earlier]);
    const q = await queueOf(h, s);
    expect(q.cards.map((c) => c.key)).toEqual([earlier, later]);
    expect((await badgesOf(h, s)).decisions).toBe(2);
  });

  it('AC3: clearing the problem removes the card and lowers the badge; AC4: clearing it again is a no-op', async () => {
    const s = await newDecisionsShop(h);
    await addInStock(h, s, 'TAG-8802');
    const code = await raised(h, s.staff, 'piece', 'TAG-8802');
    expect((await badgesOf(h, s)).decisions).toBe(1);
    const cleared = await h.call('clearProblem', { problemId: code }, { session: s.owner });
    expect(cleared.status, JSON.stringify(cleared.body)).toBe(200);
    expect(await queueOf(h, s)).toMatchObject({ cards: [], total: 0 });
    expect((await badgesOf(h, s)).decisions).toBe(0);
    const again = await h.call('clearProblem', { problemId: code }, { session: s.owner });
    expect(again.status).toBe(200);
    expect((await queueOf(h, s)).total).toBe(0);
  });
});
