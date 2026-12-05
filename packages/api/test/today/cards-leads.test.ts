/**
 * EP-31-S6: leads near or past the SLA as cards: the window before the limit, the late wording,
 * the action by state, the cap of 3 with one "more leads" card, and the shop's SLA hours.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { newParcelShop } from '../parcels/parcel-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { addLead, cardsOf, HOUR, MIN, setLeadSla } from './today-test-helpers.js';
describeDb('EP-31-S6 leads near or past the SLA', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });
  it('AC1: with an 8 h SLA, a lead that arrived 7 hours ago has 1 hour left and reads as a wait card', async () => {
    const s = await newParcelShop(h);
    await addLead(h, s.shop, 'LD-2026-204', 7 * HOUR, { title: 'Sharma wedding' });
    expect(await cardsOf(h, s.staff)).toEqual([
      {
        key: 'LD-2026-204',
        kind: 'lead_sla',
        tone: 'wait',
        title: "Ramesh Sharma's lead is close to the 8 h limit",
        detail: 'Sharma wedding · arrived 7 hours ago. Open it before the owner is told.',
        action: { label: 'Work it', route: 'lead-convert', params: { leadId: 'LD-2026-204' } },
      },
    ]);
  });
  it('AC2: a lead past the SLA is a stop card ending "The owner has been told."', async () => {
    const s = await newParcelShop(h);
    await addLead(h, s.shop, 'LD-2026-201', 9 * HOUR + 10 * MIN, { title: 'Sharma wedding' });
    const [card] = await cardsOf(h, s.staff);
    expect(card).toMatchObject({ tone: 'stop', title: "Ramesh Sharma's lead is past the 8 h limit" });
    expect(card.detail).toBe('Sharma wedding · arrived 9 hours ago. The owner has been told.');
  });
  it('AC3: needs_glance gets "Check it" on lead-review, opened gets "Work it"; being worked, converted and lost get no card', async () => {
    const s = await newParcelShop(h);
    await addLead(h, s.shop, 'LD-1', 9 * HOUR, { state: 'needs_glance' });
    await addLead(h, s.shop, 'LD-2', 8 * HOUR + 30 * MIN, { state: 'opened' });
    for (const [code, state] of [['LD-3', 'being_worked'], ['LD-4', 'converted'], ['LD-5', 'lost']] as const) {
      await addLead(h, s.shop, code, 20 * HOUR, { state });
    }
    expect((await cardsOf(h, s.staff)).map((c) => [c.key, c.action])).toEqual([
      ['LD-1', { label: 'Check it', route: 'lead-review', params: { leadId: 'LD-1' } }],
      ['LD-2', { label: 'Work it', route: 'lead-convert', params: { leadId: 'LD-2' } }],
    ]);
  });
  it('AC4: five leads near or past the limit give 3 cards, longest elapsed first, and one "2 more leads" card', async () => {
    const s = await newParcelShop(h);
    for (const [code, ago] of [['LD-A', 7 * HOUR], ['LD-B', 11 * HOUR], ['LD-C', 9 * HOUR], ['LD-D', 8 * HOUR + 30 * MIN], ['LD-E', 10 * HOUR]] as const) {
      await addLead(h, s.shop, code, ago);
    }
    const cards = await cardsOf(h, s.staff);
    expect(cards.map((c) => c.key)).toEqual(['LD-B', 'LD-E', 'LD-C', 'more-leads']);
    expect(cards[3]).toEqual({
      key: 'more-leads',
      kind: 'more_leads',
      tone: 'wait',
      title: '2 more leads are close to or past the limit',
      detail: 'They are all in the inbox.',
      action: { label: 'See leads', route: 'leads', params: {} },
    });
  });
  it('rule: a lead 3 hours from the limit has no card, 2 hours has one', async () => {
    const s = await newParcelShop(h);
    await addLead(h, s.shop, 'LD-FAR', 5 * HOUR + 10 * MIN);
    await addLead(h, s.shop, 'LD-NEAR', 6 * HOUR);
    expect((await cardsOf(h, s.staff)).map((c) => c.key)).toEqual(['LD-NEAR']);
  });
  it('AC5: with the SLA set to 6 hours the text says 6 h, and the window moves with it', async () => {
    const s = await newParcelShop(h);
    await addLead(h, s.shop, 'LD-5H', 5 * HOUR);
    await addLead(h, s.shop, 'LD-7H', 7 * HOUR);
    expect((await cardsOf(h, s.staff)).map((c) => c.key)).toEqual(['LD-7H']);
    await setLeadSla(h, s.shop, 6);
    const cards = await cardsOf(h, s.staff);
    expect(cards.map((c) => [c.key, c.title])).toEqual([
      ['LD-7H', "Ramesh Sharma's lead is past the 6 h limit"],
      ['LD-5H', "Ramesh Sharma's lead is close to the 6 h limit"],
    ]);
  });
});
