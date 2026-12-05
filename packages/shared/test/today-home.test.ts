import { describe, expect, it } from 'vitest';
import {
  agoWords,
  jobProblemCard,
  LEAD_CARD_CAP,
  LEAD_CARD_WINDOW_HOURS,
  LEAD_WORK_ROUTE,
  leadSlaCard,
  moreLeadsCard,
  openParcelCard,
  parcelMismatchCard,
  parcelProblemCard,
  parcelStepRoute,
  pieceProblemCard,
  plural,
  rankTodayCards,
  shopGreeting,
  shopLongDate,
  TODAY_ACTION_ROUTES,
  TODAY_CARD_KINDS,
  TODAY_CARD_TIERS,
  type TodayCardKind,
  wishDueLine,
} from '../src/index.js';
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const NOW = Date.parse('2026-11-01T05:36:00Z');
const seed = (key: string, kind: TodayCardKind, since: number) => ({ key, kind, since });
describe('EP-31-S2 the card order (leads first)', () => {
  it('holds every kind once, leads first', () => {
    expect(TODAY_CARD_TIERS).toEqual([
      ['lead_sla'],
      ['more_leads'],
      ['parcel_mismatch', 'parcel_problem'],
      ['job_problem', 'piece_problem'],
      ['parcel_unweighed', 'parcel_untagged', 'parcel_ready'],
    ]);
    expect([...TODAY_CARD_TIERS.flat()].sort()).toEqual([...TODAY_CARD_KINDS].sort());
  });
  it('AC1, AC3 and AC5: a fixed seed list ranks to the stored order', () => {
    const cards = [
      seed('BATCH-2026-043', 'parcel_untagged', 100),
      seed('more-leads', 'more_leads', 0),
      seed('PR-012', 'piece_problem', 50),
      seed('BATCH-2026-046', 'parcel_unweighed', 90),
      seed('BATCH-2026-044', 'parcel_mismatch', 80),
      seed('LD-2026-205', 'lead_sla', 40),
      seed('MO-2026-118', 'job_problem', 10),
      seed('BATCH-2026-045', 'parcel_problem', 70),
      seed('BATCH-2026-047', 'parcel_ready', 60),
      seed('LD-2026-201', 'lead_sla', 30),
    ];
    expect(rankTodayCards(cards).map((c) => c.key)).toEqual([
      'LD-2026-201',
      'LD-2026-205',
      'more-leads',
      'BATCH-2026-045',
      'BATCH-2026-044',
      'MO-2026-118',
      'PR-012',
      'BATCH-2026-047',
      'BATCH-2026-046',
      'BATCH-2026-043',
    ]);
  });
  it('AC4: in one tier the oldest comes first, and the same time falls back to the key', () => {
    const cards = [seed('B', 'parcel_mismatch', 5), seed('A', 'parcel_mismatch', 5), seed('Z', 'parcel_problem', 1), seed('C', 'parcel_mismatch', 9)];
    expect(rankTodayCards(cards).map((c) => c.key)).toEqual(['Z', 'A', 'B', 'C']);
    expect(rankTodayCards([...cards].reverse()).map((c) => c.key)).toEqual(['Z', 'A', 'B', 'C']);
  });
  it('more_leads stays after the lead_sla cards however old it is', () => {
    const cards = [seed('more-leads', 'more_leads', 0), seed('LD-1', 'lead_sla', 999)];
    expect(rankTodayCards(cards).map((c) => c.kind)).toEqual(['lead_sla', 'more_leads']);
  });
  it('does not change its input', () => {
    const cards = [seed('b', 'parcel_ready', 1), seed('a', 'lead_sla', 1)];
    rankTodayCards(cards);
    expect(cards.map((c) => c.key)).toEqual(['b', 'a']);
  });
});
describe('EP-31 constants', () => {
  it('names the window, the cap, the lead route and the route ids', () => {
    expect(LEAD_CARD_WINDOW_HOURS).toBe(2);
    expect(LEAD_CARD_CAP).toBe(3);
    expect(LEAD_WORK_ROUTE).toBe('lead-convert');
    expect(TODAY_ACTION_ROUTES).not.toContain('parcel-clear');
  });
});
describe('EP-31 words for time', () => {
  it('agoWords uses whole words, singular and plural', () => {
    expect(agoWords(NOW - 20 * MIN, NOW)).toBe('20 minutes ago');
    expect(agoWords(NOW - 30_000, NOW)).toBe('1 minute ago');
    expect(agoWords(NOW - 7 * HOUR, NOW)).toBe('7 hours ago');
    expect(agoWords(NOW - HOUR, NOW)).toBe('1 hour ago');
    expect(agoWords(NOW - 23.9 * HOUR, NOW)).toBe('23 hours ago');
    expect(agoWords(NOW - DAY, NOW)).toBe('1 day ago');
    expect(agoWords(NOW - 3 * DAY, NOW)).toBe('3 days ago');
    expect(agoWords(NOW + MIN, NOW)).toBe('1 minute ago');
  });
  it('plural counts one piece in the singular', () => {
    expect(plural(1, 'piece')).toBe('1 piece');
    expect(plural(12, 'piece')).toBe('12 pieces');
    expect(plural(0, 'piece')).toBe('0 pieces');
  });
  it('S3: 23:30 UTC on 31 October is 05:00 on Sunday 1 November in the shop', () => {
    const at = Date.parse('2026-10-31T23:30:00Z');
    expect(shopGreeting(at)).toBe('Good morning');
    expect(shopLongDate(at)).toBe('Sunday, 1 November 2026');
  });
  it('S3: the greeting changes at 12:00 and 17:00 shop time', () => {
    expect(shopGreeting(Date.parse('2026-11-01T06:29:00Z'))).toBe('Good morning');
    expect(shopGreeting(Date.parse('2026-11-01T06:30:00Z'))).toBe('Good afternoon');
    expect(shopGreeting(Date.parse('2026-11-01T11:29:00Z'))).toBe('Good afternoon');
    expect(shopGreeting(Date.parse('2026-11-01T11:30:00Z'))).toBe('Good evening');
  });
});
describe('EP-31 card words', () => {
  it('S4 AC1: a mismatch says how short, how many pieces, and when it was sent', () => {
    expect(parcelMismatchCard({ code: 'BATCH-2026-044', karigarName: 'Mahesh Soni', gapNetUnits: -1380, pieceCount: 12, stoppedAt: NOW - 20 * MIN }, NOW)).toEqual({
      kind: 'parcel_mismatch',
      tone: 'stop',
      title: 'Parcel from Mahesh Soni is 138 mg short',
      detail: 'BATCH-2026-044 · 12 pieces held back from the showcase. Only the owner can release this. Sent to him 20 minutes ago.',
      action: { label: 'Open parcel', route: 'parcel-match', params: { parcelId: 'BATCH-2026-044' } },
    });
  });
  it('S4 AC1: a gap over the weight says over, one piece is singular, no stop time drops the sentence', () => {
    const card = parcelMismatchCard({ code: 'BATCH-2026-044', karigarName: 'Mahesh Soni', gapNetUnits: 120, pieceCount: 1, stoppedAt: null }, NOW);
    expect(card.title).toBe('Parcel from Mahesh Soni is 12 mg over');
    expect(card.detail).toBe('BATCH-2026-044 · 1 piece held back from the showcase. Only the owner can release this.');
  });
  it('S4 AC2: a parcel stopped by a problem', () => {
    expect(parcelProblemCard({ code: 'BATCH-2026-045', karigarName: 'Lakshmi Devi' })).toEqual({
      kind: 'parcel_problem',
      tone: 'stop',
      title: 'Parcel BATCH-2026-045 from Lakshmi Devi is stopped',
      detail: 'Someone raised a problem on it. Only the owner can start it again.',
      action: { label: 'Open parcel', route: 'parcel-match', params: { parcelId: 'BATCH-2026-045' } },
    });
  });
  it('S4 AC3 and AC4: a job has no action, a piece opens stock', () => {
    const text = 'Two kemp stones cracked while setting. I need a replacement before I can finish.';
    expect(jobProblemCard({ targetId: 'MO-2026-118', text, raisedByName: 'Vijay Kumar' })).toEqual({
      kind: 'job_problem',
      tone: 'stop',
      title: 'Vijay Kumar stopped job MO-2026-118',
      detail: `${text} Only the owner can start it again.`,
      action: null,
    });
    const piece = pieceProblemCard({ targetId: 'TAG-9012', text: 'Hallmark does not match.', raisedByName: 'Deepak Rao' });
    expect(piece.title).toBe('Deepak Rao stopped piece TAG-9012');
    expect(piece.action).toEqual({ label: 'Open piece', route: 'stock', params: { pieceId: 'TAG-9012' } });
    expect(pieceProblemCard({ targetId: 'TAG-1', text: 'x.', raisedByName: null }).title).toBe('Someone stopped piece TAG-1');
  });
  it('S5: not weighed, untagged and ready each open their own step', () => {
    const base = { karigarName: 'Lakshmi Devi', arrivedAt: NOW - DAY };
    expect(openParcelCard({ ...base, code: 'BATCH-2026-046', weighings: 0, tagged: 0, expected: 21 }, NOW)).toEqual({
      kind: 'parcel_unweighed',
      tone: 'gold',
      title: 'BATCH-2026-046 from Lakshmi Devi has not been weighed',
      detail: 'Weigh the whole parcel before anything is tagged.',
      action: { label: 'Weigh it', route: 'parcel-arrival', params: { parcelId: 'BATCH-2026-046' } },
    });
    expect(openParcelCard({ ...base, code: 'BATCH-2026-043', weighings: 1, tagged: 12, expected: 21 }, NOW)).toEqual({
      kind: 'parcel_untagged',
      tone: 'wait',
      title: '9 pieces still untagged in BATCH-2026-043',
      detail: "Lakshmi Devi's parcel · arrived 1 day ago. Tag them to finish reconciling the parcel weight.",
      action: { label: 'Tag pieces', route: 'parcel-tag', params: { parcelId: 'BATCH-2026-043' } },
    });
    expect(openParcelCard({ ...base, code: 'BATCH-2026-043', weighings: 1, tagged: 21, expected: 21 }, NOW)).toEqual({
      kind: 'parcel_ready',
      tone: 'gold',
      title: 'BATCH-2026-043 is fully tagged and ready to match',
      detail: "Lakshmi Devi's parcel · 21 pieces. Check it and release it to the showcase.",
      action: { label: 'Match and release', route: 'parcel-match', params: { parcelId: 'BATCH-2026-043' } },
    });
  });
  it('S5 AC5: one piece untagged is singular', () => {
    const card = openParcelCard({ code: 'BATCH-2026-043', karigarName: 'Lakshmi Devi', arrivedAt: NOW, weighings: 1, tagged: 20, expected: 21 }, NOW);
    expect(card.title).toBe('1 piece still untagged in BATCH-2026-043');
  });
  it('parcelStepRoute follows the stage', () => {
    expect([parcelStepRoute(1), parcelStepRoute(2), parcelStepRoute(3)]).toEqual(['parcel-arrival', 'parcel-tag', 'parcel-match']);
  });
  it('S6: a lead with 1 hour left, a late lead, and the route by state', () => {
    const lead = { code: 'LD-2026-204', customerName: 'Ramesh Sharma', title: 'Sharma wedding', state: 'opened' as const, arrivedAt: NOW - 7 * HOUR, late: false, slaHours: 8 };
    expect(leadSlaCard(lead, NOW)).toEqual({
      kind: 'lead_sla',
      tone: 'wait',
      title: "Ramesh Sharma's lead is close to the 8 h limit",
      detail: 'Sharma wedding · arrived 7 hours ago. Open it before the owner is told.',
      action: { label: 'Work it', route: LEAD_WORK_ROUTE, params: { leadId: 'LD-2026-204' } },
    });
    const late = leadSlaCard({ ...lead, late: true, state: 'needs_glance', arrivedAt: NOW - 9 * HOUR }, NOW);
    expect(late.tone).toBe('stop');
    expect(late.title).toBe("Ramesh Sharma's lead is past the 8 h limit");
    expect(late.detail).toBe('Sharma wedding · arrived 9 hours ago. The owner has been told.');
    expect(late.action).toEqual({ label: 'Check it', route: 'lead-review', params: { leadId: 'LD-2026-204' } });
  });
  it('S6 AC4: the rest fold into one card', () => {
    expect(moreLeadsCard(2)).toEqual({
      kind: 'more_leads',
      tone: 'wait',
      title: '2 more leads are close to or past the limit',
      detail: 'They are all in the inbox.',
      action: { label: 'See leads', route: 'leads', params: {} },
    });
    expect(moreLeadsCard(1).title).toBe('1 more lead is close to or past the limit');
  });
});
describe('EP-31-S9 the wish line', () => {
  it('names one purchase, counts several, and falls back to the group', () => {
    expect(wishDueLine({ group: 'VIP Bridal', lastPieceName: 'Polki kada', pieceCount: 1 })).toBe('VIP Bridal · last bought Polki kada');
    expect(wishDueLine({ group: 'High net worth', lastPieceName: 'Solitaire ring', pieceCount: 4 })).toBe('High net worth · 4 purchases');
    expect(wishDueLine({ group: 'Regular', lastPieceName: null, pieceCount: 1 })).toBe('Regular · 1 purchase');
    expect(wishDueLine({ group: 'Regular', lastPieceName: null, pieceCount: 0 })).toBe('Regular');
  });
});
