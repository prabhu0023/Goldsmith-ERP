/**
 * EP-32-S5: the edits card (all open proposals, the three oldest named) and the scrap card (all
 * pending scrap requests), one card each however many rows they hold. Scrap rows are inserted
 * directly: nothing creates them until EP-27.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import type { Harness } from '../support/api-harness.js';
import {
  addInStock,
  addScrapRequest,
  badgesOf,
  hoursBefore,
  newDecisionsShop,
  proposeEdit,
  queueOf,
  startDecisionsHarness,
} from './decisions-test-helpers.js';

describeDb('EP-32-S5 open edit proposals and scrap requests as one card each', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startDecisionsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  const EDITS_NOTE = 'You read the change, a token comes to your WhatsApp, and you apply it. Staff never touch the field.';
  const SCRAP_NOTE = 'Marking it scrap closes the piece and puts its gold back in the metal pool to issue again.';

  it('S5 AC1: Rajesh\'s 40 mg off TAG-8841 and Deepak\'s stone count on TAG-9012 make one card', async () => {
    const s = await newDecisionsShop(h);
    await addInStock(h, s, 'TAG-8841');
    await addInStock(h, s, 'TAG-9012');
    await h.pool.query(`update pieces set stone_count = 4 where shop_id = $1 and tag_no = 'TAG-9012'`, [s.shop.shopId]);
    await proposeEdit(h, s.staff, 'TAG-8841', 'grossG', '48.6100');
    await proposeEdit(h, s.deepak, 'TAG-9012', 'stoneCount', '5');
    // Rajesh's is the older proposal.
    await h.pool.query(`update piece_edits e set proposed_at = proposed_at - interval '1 hour' from pieces p where p.id = e.piece_id and p.tag_no = 'TAG-8841'`);
    const q = await queueOf(h, s);
    expect(q.cards).toHaveLength(1);
    expect(q.cards[0]).toMatchObject({
      key: 'edits',
      kind: 'edits',
      block: 'blocking',
      title: '2 edits proposed on tags in stock',
      detail: 'Rajesh wants 40 mg off TAG-8841 · Deepak wants the stone count changed on TAG-9012',
      note: EDITS_NOTE,
      action: { label: 'Read them', route: 'edit-apply', params: {} },
    });
  });

  it('S5 AC2: five open proposals name the three oldest and end "and 2 more"; the badge counts the card as 1', async () => {
    const s = await newDecisionsShop(h);
    for (let i = 1; i <= 5; i++) {
      await addInStock(h, s, `TAG-80${i}`);
      await proposeEdit(h, i % 2 ? s.staff : s.deepak, `TAG-80${i}`, 'grossG', '48.6100');
      await h.pool.query(
        `update piece_edits e set proposed_at = now() - make_interval(hours => $2::int) from pieces p where p.id = e.piece_id and p.tag_no = $1`,
        [`TAG-80${i}`, i],
      );
    }
    const q = await queueOf(h, s);
    const [card] = q.cards;
    expect(card.title).toBe('5 edits proposed on tags in stock');
    // Proposed longest ago is TAG-805, then TAG-804, TAG-803.
    expect(card.detail).toBe('Rajesh wants 40 mg off TAG-805 · Deepak wants 40 mg off TAG-804 · Rajesh wants 40 mg off TAG-803 · and 2 more');
    expect(q.total).toBe(1);
    expect((await badgesOf(h, s)).decisions).toBe(1);
  });

  it('a token sent counts as open; an applied, refused or voided edit does not', async () => {
    const s = await newDecisionsShop(h);
    const tags = ['TAG-81', 'TAG-82', 'TAG-83', 'TAG-84'];
    for (const tag of tags) await addInStock(h, s, tag);
    const codes: string[] = [];
    for (const tag of tags) codes.push(await proposeEdit(h, s.staff, tag, 'grossG', '40.0000'));
    await h.pool.query(`update piece_edits set status = 'token_sent' where shop_id = $1 and code = $2`, [s.shop.shopId, codes[0]]);
    await h.pool.query(`update piece_edits set status = 'void', void_reason = 'sold', decided_at = now() where shop_id = $1 and code = $2`, [s.shop.shopId, codes[2]]);
    const decided = `update piece_edits set status = $3, decided_at = now(), decided_by_id = (select id from users where shop_id = $1 and role = 'owner') where shop_id = $1 and code = $2`;
    await h.pool.query(decided, [s.shop.shopId, codes[1], 'refused']);
    await h.pool.query(decided, [s.shop.shopId, codes[3], 'applied']);
    expect((await queueOf(h, s)).cards[0].title).toBe('1 edit proposed on a tag in stock');
  });

  it('S5 AC3: a pending scrap request reads "1 piece to be marked as scrap" with days unsold, pure gold and who asked', async () => {
    const s = await newDecisionsShop(h);
    const piece = await addInStock(h, s, 'TAG-7001', { name: 'Temple Nakshi Haram', inStockDaysAgo: 108, grossUnits: 784_000, stoneUnits: 0 });
    await addScrapRequest(h, s, piece, { requestedBy: 'Rajesh Verma' });
    const q = await queueOf(h, s);
    expect(q.cards).toHaveLength(1);
    expect(q.cards[0]).toMatchObject({
      key: 'scrap',
      kind: 'scrap',
      block: 'blocking',
      title: '1 piece to be marked as scrap',
      detail: 'Temple Nakshi Haram · 108 days unsold · 78.4000 g pure gold · asked by Rajesh',
      note: SCRAP_NOTE,
      action: { label: 'Decide', route: 'scrap-decision', params: {} },
    });
  });

  it('S5 AC3: pure gold is gross minus stones, and days count Kolkata calendar days', async () => {
    const s = await newDecisionsShop(h);
    // In stock at 20:00 UTC on 19 November = 01:30 on 20 November in Kolkata; the clock is 21 November 15:30 there: 1 day.
    const piece = await addInStock(h, s, 'TAG-7002', { name: 'Kasu Mala', grossUnits: 500_000, stoneUnits: 15_500 });
    await h.pool.query('update pieces set in_stock_at = $2 where id = $1', [piece, '2026-11-19T20:00:00Z']);
    await addScrapRequest(h, s, piece);
    expect((await queueOf(h, s)).cards[0].detail).toBe('Kasu Mala · 1 day unsold · 48.4500 g pure gold · asked by Rajesh');
  });

  it('S5 AC5: scrapped and declined requests are not on the card, so the card is gone when none is pending', async () => {
    const s = await newDecisionsShop(h);
    await addScrapRequest(h, s, await addInStock(h, s, 'TAG-1'), { code: 'SR-1', status: 'scrapped' });
    await addScrapRequest(h, s, await addInStock(h, s, 'TAG-2'), { code: 'SR-2', status: 'declined' });
    expect((await queueOf(h, s)).cards).toEqual([]);
    await addScrapRequest(h, s, await addInStock(h, s, 'TAG-3'), { code: 'SR-3' });
    expect((await queueOf(h, s)).cards.map((c) => c.kind)).toEqual(['scrap']);
    await h.pool.query(`update scrap_requests set status = 'scrapped', decided_at = now() where shop_id = $1 and code = 'SR-3'`, [s.shop.shopId]);
    expect((await queueOf(h, s)).cards).toEqual([]);
  });

  it('S5 AC5: when the last proposal is refused the edits card is gone', async () => {
    const s = await newDecisionsShop(h);
    await addInStock(h, s, 'TAG-8841');
    const code = await proposeEdit(h, s.staff, 'TAG-8841', 'grossG', '48.6100');
    expect((await queueOf(h, s)).cards.map((c) => c.kind)).toEqual(['edits']);
    const refused = await h.call('refuseEdit', { editId: code, version: 1, reason: 'Not needed' }, { session: s.owner });
    expect(refused.status, JSON.stringify(refused.body)).toBe(200);
    expect((await queueOf(h, s)).cards).toEqual([]);
  });

  it('names at most three scrap requests, oldest first, and ends "and N more"', async () => {
    const s = await newDecisionsShop(h);
    for (let i = 1; i <= 4; i++) {
      const piece = await addInStock(h, s, `TAG-90${i}`, { name: `Piece ${i}`, grossUnits: 100_000 * i, stoneUnits: 0, inStockDaysAgo: 10 });
      await addScrapRequest(h, s, piece, { code: `SR-${i}`, requestedAt: hoursBefore(10 - i) });
    }
    const [card] = (await queueOf(h, s)).cards;
    expect(card.title).toBe('4 pieces to be marked as scrap');
    expect(card.detail).toBe(
      'Piece 1 · 10 days unsold · 10.0000 g pure gold · asked by Rajesh | Piece 2 · 10 days unsold · 20.0000 g pure gold · asked by Rajesh | ' +
        'Piece 3 · 10 days unsold · 30.0000 g pure gold · asked by Rajesh | and 1 more',
    );
  });
});
