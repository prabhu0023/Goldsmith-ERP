/**
 * EP-31-S1 and S2: Read Today cards as one call: the three-card answer, the card shape, no
 * owner-only route, the same set for the owner, a karigar refused, and the order of the cards
 * (leads first, then stops, then parcels; oldest first; the key last).
 */
import { contract, TODAY_ACTION_ROUTES, TODAY_CARD_KINDS, TODAY_CARD_TONES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { stoppedParcel } from '../match-gate/match-gate-helpers.js';
import { newParcelShop } from '../parcels/parcel-test-helpers.js';
import { addJob } from '../live/live-test-helpers.js';
import { HALLMARK, raise, stockPiece } from '../problems/problem-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { addLakshmi, addLead, addVijay, before, cardsOf, DAY, HOUR, openParcel } from './today-test-helpers.js';
describeDb('EP-31-S1, S2 Read Today cards: one call, ranked', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });
  /** BATCH-2026-044 stopped on a mismatch, BATCH-2026-043 with 9 untagged, one lead with 1 hour left. */
  const threeItems = async () => {
    const s = await newParcelShop(h);
    await stoppedParcel(h, s);
    await openParcel(h, s, 'BATCH-2026-043', await addLakshmi(h, s.shop), { tagged: 3, firstTag: 9201 });
    await addLead(h, s.shop, 'LD-2026-204', 7 * HOUR);
    return s;
  };
  it('S1 AC1 and S2 AC3: Rajesh gets exactly three cards: the lead, then BATCH-2026-044, then BATCH-2026-043', async () => {
    const s = await threeItems();
    expect((await cardsOf(h, s.staff)).map((c) => c.key)).toEqual(['LD-2026-204', 'BATCH-2026-044', 'BATCH-2026-043']);
  });
  it('S1 AC2: every card has key, kind, tone, title, detail and an action with a label and a route id', async () => {
    const s = await threeItems();
    const res = await h.call('readTodayCards', {}, { session: s.staff });
    expect(contract.readTodayCards.result.safeParse(res.body).success).toBe(true);
    for (const card of (res.body as { cards: Array<Record<string, unknown>> }).cards) {
      expect(Object.keys(card).sort()).toEqual(['action', 'detail', 'key', 'kind', 'title', 'tone']);
      expect(TODAY_CARD_KINDS).toContain(card.kind);
      expect(TODAY_CARD_TONES).toContain(card.tone);
      const action = card.action as { label: string; route: string };
      expect(action.label).not.toBe('');
      expect(TODAY_ACTION_ROUTES).toContain(action.route);
    }
  });
  it('S1 AC3: no action points to parcel-clear, and the mismatch card opens parcel-match', async () => {
    const s = await threeItems();
    const cards = await cardsOf(h, s.staff);
    expect(JSON.stringify(cards)).not.toContain('parcel-clear');
    expect(cards.find((c) => c.key === 'BATCH-2026-044')?.action).toEqual({
      label: 'Open parcel',
      route: 'parcel-match',
      params: { parcelId: 'BATCH-2026-044' },
    });
  });
  it('S1 AC4: the owner gets the same cards as staff; a karigar is refused and gets no card', async () => {
    const s = await threeItems();
    expect(await cardsOf(h, s.owner)).toEqual(await cardsOf(h, s.staff));
    const refused = await h.call('readTodayCards', {}, { session: s.karigar });
    expect(refused.status).toBe(403);
    expect(refused.body).toEqual({ code: 'forbidden', message: 'A karigar can only work on their own jobs.' });
  });
  it('S1 rule: the answer holds no money or phone field', async () => {
    const s = await threeItems();
    await addLead(h, s.shop, 'LD-2026-205', 9 * HOUR);
    const text = JSON.stringify(await cardsOf(h, s.staff));
    expect(text).not.toMatch(/price|rupee|INR|phone|\+91/i);
  });
  it('S2 AC1, AC3, AC4: every kind in the leads-first order; same kind oldest first; the key breaks a tie', async () => {
    const s = await newParcelShop(h);
    const lakshmi = await addLakshmi(h, s.shop);
    const vijay = await addVijay(h, s.shop);
    // Parcels (karigar Lakshmi unless stated), oldest to newest within a kind.
    await openParcel(h, s, 'BATCH-2026-050', lakshmi, { weighed: false, arrivedAgoMs: 3 * DAY });
    await openParcel(h, s, 'BATCH-2026-049', lakshmi, { weighed: false, arrivedAgoMs: 4 * DAY });
    await openParcel(h, s, 'BATCH-2026-048', lakshmi, { tagged: 3, arrivedAgoMs: 2 * DAY, firstTag: 9201 });
    await openParcel(h, s, 'BATCH-2026-047', lakshmi, { tagged: 12, arrivedAgoMs: DAY, firstTag: 9301 });
    await openParcel(h, s, 'BATCH-2026-045', lakshmi, { weighed: false, arrivedAgoMs: 5 * DAY });
    expect((await raise(h, s.staff, 'parcel', 'BATCH-2026-045')).status).toBe(200);
    await stoppedParcel(h, s);
    await h.pool.query(`update parcels set stopped_at = $2 where shop_id = $1 and code in ('BATCH-2026-044', 'BATCH-2026-045')`, [s.shop.shopId, before(6 * HOUR)]);
    await addJob(h.pool, s.shop, 'MO-2026-118', vijay.karigarId);
    const job = (await raise(h, vijay.session, 'job', 'MO-2026-118', 'Two kemp stones cracked while setting.')).body.id as string;
    await stockPiece(h, s.shop, 'TAG-9012');
    const piece = (await raise(h, s.staff, 'piece', 'TAG-9012', HALLMARK)).body.id as string;
    await h.pool.query('update problems set raised_at = $2 where shop_id = $1 and code = $3', [s.shop.shopId, before(3 * HOUR), job]);
    await h.pool.query('update problems set raised_at = $2 where shop_id = $1 and code = $3', [s.shop.shopId, before(2 * HOUR), piece]);
    for (const [code, ago] of [['LD-1', 12 * HOUR], ['LD-2', 11 * HOUR], ['LD-3', 10 * HOUR], ['LD-4', 9 * HOUR], ['LD-5', 7 * HOUR]] as const) {
      await addLead(h, s.shop, code, ago);
    }
    const cards = await cardsOf(h, s.staff);
    expect(cards.map((c) => [c.kind, c.key])).toEqual([
      ['lead_sla', 'LD-1'],
      ['lead_sla', 'LD-2'],
      ['lead_sla', 'LD-3'],
      ['more_leads', 'more-leads'],
      // Stopped 6 hours ago both: the key breaks the tie.
      ['parcel_mismatch', 'BATCH-2026-044'],
      ['parcel_problem', 'BATCH-2026-045'],
      ['job_problem', job],
      ['piece_problem', piece],
      // Oldest arrival first within the intake tier: 049 (4 d), 050 (3 d), 048 (2 d), 047 (1 d).
      ['parcel_unweighed', 'BATCH-2026-049'],
      ['parcel_unweighed', 'BATCH-2026-050'],
      ['parcel_untagged', 'BATCH-2026-048'],
      ['parcel_ready', 'BATCH-2026-047'],
    ]);
    expect(cards.some((c) => c.title === '')).toBe(false);
  });
});
