import { describe, expect, it } from 'vitest';
import {
  ageingDetail,
  approvalOverdueCard,
  approvalReturnCard,
  ageingTitle,
  averageGapMg,
  EDITS_CARD_NAMED,
  editsCard,
  groupGrams,
  lateLeadsDetail,
  mismatchCard,
  numberWord,
  overdueJobsDetail,
  overdueJobsTitle,
  ownerHeadline,
  problemCard,
  scrapCard,
  shopLongDate,
  wentThroughHeadline,
  wentThroughOutLine,
  wentThroughSummary,
} from '../src/index.js';

const at = (iso: string): number => Date.parse(iso);

describe('headline and date (S2)', () => {
  it('counts what is waiting', () => {
    expect(ownerHeadline(6)).toBe('Six things are waiting on you');
    expect(ownerHeadline(1)).toBe('One thing is waiting on you');
    expect(ownerHeadline(0)).toBe('Nothing needs you');
    expect(ownerHeadline(11)).toBe('11 things are waiting on you');
  });

  it('writes numbers as words to ten and digits above', () => {
    expect(numberWord(6)).toBe('six');
    expect(numberWord(10)).toBe('ten');
    expect(numberWord(11)).toBe('11');
  });

  it('shows the Kolkata date at 03:05 UTC on 1 November (08:35 there)', () => {
    expect(shopLongDate(at('2026-11-01T03:05:00Z'))).toBe('Sunday, 1 November 2026');
  });

  it('shows the next Kolkata day at 23:30 UTC on 31 October', () => {
    expect(shopLongDate(at('2026-10-31T23:30:00Z'))).toBe('Sunday, 1 November 2026');
    expect(shopLongDate(at('2026-10-31T18:00:00Z'))).toBe('Saturday, 31 October 2026');
  });
});

describe('average gap (S3 AC2)', () => {
  it('310 units is 31 mg and 315 units rounds half up to 32 mg', () => {
    expect(averageGapMg([310])).toBe(31);
    expect(averageGapMg([315])).toBe(32);
    expect(averageGapMg([314])).toBe(31);
  });

  it('averages the absolute gaps in whole numbers', () => {
    expect(averageGapMg([100, 520, 300, 300, 300, 340])).toBe(31);
    expect(averageGapMg([-310, 310])).toBe(31);
  });

  it('has no average without a gap', () => {
    expect(averageGapMg([])).toBeNull();
  });
});

describe('mismatch card (S3)', () => {
  const base = {
    parcelCode: 'BATCH-2026-044',
    karigarName: 'Mahesh Soni',
    gapUnits: -1380,
    pieces: 12,
    measuredUnits: 4471620,
    expectedUnits: 4473000,
    // 09:12 Asia/Kolkata
    stoppedAt: at('2026-11-01T03:42:00Z'),
  };

  it('reads like the mockup', () => {
    const card = mismatchCard({ ...base, recentGapsUnits: [310, 310, 310, 310, 310, 310] });
    expect(card.title).toBe('BATCH-2026-044 will not weigh up · 138 mg short');
    expect(card.detail).toBe('Mahesh Soni · 12 pieces frozen · 447.1620 g vs 447.3000 g expected · submitted 09:12');
    expect(card.note).toBe('His last six parcels averaged 31 mg. Staff cannot release this one, only you can.');
  });

  it('says "over" for a gap above zero', () => {
    expect(mismatchCard({ ...base, gapUnits: 40, recentGapsUnits: [] }).title).toBe('BATCH-2026-044 will not weigh up · 4 mg over');
  });

  it('uses the singular for one earlier parcel and leaves the line out for none', () => {
    expect(mismatchCard({ ...base, recentGapsUnits: [310] }).note).toBe(
      'His last parcel averaged 31 mg. Staff cannot release this one, only you can.',
    );
    expect(mismatchCard({ ...base, recentGapsUnits: [] }).note).toBeNull();
  });

  it('uses the singular for one piece', () => {
    expect(mismatchCard({ ...base, pieces: 1, recentGapsUnits: [] }).detail).toContain('1 piece frozen');
  });
});

describe('problem card (S4)', () => {
  const input = {
    raisedByName: 'Vijay Kumar',
    raisedByRole: 'karigar' as const,
    targetKind: 'job' as const,
    targetId: 'MO-2026-118',
    text: 'Two kemp stones cracked while setting.',
    // 08:40 Asia/Kolkata
    raisedAt: at('2026-11-01T03:10:00Z'),
    dueToday: true,
  };

  it('quotes the text and says when and why it matters', () => {
    const card = problemCard(input);
    expect(card.title).toBe('Vijay Kumar stopped his own job MO-2026-118');
    expect(card.detail).toBe('"Two kemp stones cracked while setting."');
    expect(card.note).toBe('Raised from the bench 08:40 · due today · a karigar can stop the line too');
  });

  it('adds nothing for a staff stop that is not due today', () => {
    const card = problemCard({ ...input, raisedByName: 'Deepak Rao', raisedByRole: 'staff', targetKind: 'parcel', targetId: 'BATCH-2026-045', dueToday: false });
    expect(card.title).toBe('Deepak Rao stopped BATCH-2026-045');
    expect(card.note).toBe('Raised 08:40');
  });
});

describe('edits and scrap cards (S5)', () => {
  const rajesh = { proposedBy: 'Rajesh Verma', tagNo: 'TAG-8841', field: 'grossG' as const, deltaUnits: -400 };
  const deepak = { proposedBy: 'Deepak Rao', tagNo: 'TAG-9012', field: 'stoneCount' as const, deltaUnits: null };

  it('names two proposals', () => {
    const card = editsCard(2, [rajesh, deepak]);
    expect(card.title).toBe('2 edits proposed on tags in stock');
    expect(card.detail).toBe('Rajesh wants 40 mg off TAG-8841 · Deepak wants the stone count changed on TAG-9012');
    expect(card.note).toBe('You read the change, a token comes to your WhatsApp, and you apply it. Staff never touch the field.');
  });

  it('names the oldest three and ends "and 2 more" for five', () => {
    const card = editsCard(5, [rajesh, deepak, rajesh, deepak, rajesh]);
    expect(EDITS_CARD_NAMED).toBe(3);
    expect(card.title).toBe('5 edits proposed on tags in stock');
    expect(card.detail.endsWith('and 2 more')).toBe(true);
    expect(card.detail.split(' · ').length).toBe(4);
  });

  it('does not invent wording for an increase', () => {
    const card = editsCard(1, [{ ...rajesh, deltaUnits: 400 }]);
    expect(card.title).toBe('1 edit proposed on a tag in stock');
    expect(card.detail).toBe('Rajesh wants the gross weight changed on TAG-8841');
  });

  it('describes one scrap request', () => {
    const card = scrapCard(1, [{ pieceName: 'Temple Nakshi Haram', daysInStock: 108, pureUnits: 784000, requestedBy: 'Rajesh Verma' }]);
    expect(card.title).toBe('1 piece to be marked as scrap');
    expect(card.detail).toBe('Temple Nakshi Haram · 108 days unsold · 78.4000 g pure gold · asked by Rajesh');
    expect(card.note).toBe('Marking it scrap closes the piece and puts its gold back in the metal pool to issue again.');
  });

  it('leaves the metal pool out of the note while the pool is switched off', () => {
    const card = scrapCard(1, [{ pieceName: 'Temple Nakshi Haram', daysInStock: 108, pureUnits: 784000, requestedBy: 'Rajesh Verma' }], false);
    expect(card.title).toBe('1 piece to be marked as scrap');
    expect(card.note).toBe('Marking it scrap closes the piece for good.');
  });
});

describe('running late cards (S6)', () => {
  it('lists leads with the hours they waited', () => {
    expect(lateLeadsDetail([{ title: 'Sharma wedding enquiry', hoursWaiting: 11 }, { title: 'bulk chain order from Erode', hoursWaiting: 9 }])).toBe(
      'Sharma wedding enquiry (11 h) · bulk chain order from Erode (9 h)',
    );
  });

  it('lists jobs with days over, reminded or not', () => {
    expect(overdueJobsTitle(2)).toBe('2 karigar jobs past their agreed date');
    expect(
      overdueJobsDetail([
        { karigarName: 'Mahesh Soni', overdueDays: 3, reminded: true },
        { karigarName: 'Lakshmi Devi', overdueDays: 1, reminded: true },
      ]),
    ).toBe('Mahesh Soni 3 days over · Lakshmi Devi 1 day over · both reminded automatically');
  });

  it('says "1 day over" in the singular and counts partial reminders', () => {
    expect(overdueJobsDetail([{ karigarName: 'Lakshmi Devi', overdueDays: 1, reminded: false }])).toBe('Lakshmi Devi 1 day over');
    expect(
      overdueJobsDetail([
        { karigarName: 'A', overdueDays: 2, reminded: true },
        { karigarName: 'B', overdueDays: 1, reminded: false },
      ]),
    ).toBe('A 2 days over · B 1 day over · 1 of 2 reminded automatically');
    expect(overdueJobsTitle(1)).toBe('1 karigar job past its agreed date');
  });
});

describe('went through today (S7)', () => {
  it('reads "this morning" before noon in Kolkata and "today" after', () => {
    expect(wentThroughHeadline(3, at('2026-11-01T05:00:00Z'))).toBe('3 parcels went live this morning without you');
    expect(wentThroughHeadline(1, at('2026-11-01T08:00:00Z'))).toBe('1 parcel went live today without you');
  });

  it('sums the block', () => {
    expect(wentThroughSummary(3, 35, '1284.0000')).toBe(
      '35 pieces · 1,284.0000 g pure gold · all three matched, so the staff who tagged them released them',
    );
    expect(wentThroughSummary(1, 1, '2.5000')).toBe('1 piece · 2.5000 g pure gold · it matched, so the staff who tagged it released it');
  });

  it('counts pieces and wishes out', () => {
    expect(wentThroughOutLine(11, 0)).toBe('11 pieces went out · 0 wishes sent');
    expect(wentThroughOutLine(1, 1)).toBe('1 piece went out · 1 wish sent');
  });
});

describe('ageing card (S11)', () => {
  it('reads like the mockup', () => {
    expect(ageingTitle('196.4000', 90)).toBe('196.4000 g of gold has not moved in 90 days');
    expect(ageingDetail(6, 'Temple', 108)).toBe('6 pieces, mostly Temple style · tied up on the floor · oldest is 108 days');
  });

  it('leaves the style out when there is none', () => {
    expect(ageingDetail(1, null, 1)).toBe('1 piece · tied up on the floor · oldest is 1 day');
  });
});

describe('on approval cards', () => {
  it('the return card names the memo, the pieces and the wait, and never a customer', () => {
    const card = approvalReturnCard({ code: 'APR-2026-001', tags: ['TAG-8841'], daysHeld: 0 });
    expect(card.title).toBe('APR-2026-001 · 1 piece came back at a different weight');
    expect(card.detail).toBe('TAG-8841 · waiting since today');
    expect(card.note).toBe('Accept it to put the piece back in stock, or reject it to keep it out with the customer.');
    const many = approvalReturnCard({ code: 'APR-2026-002', tags: ['TAG-1', 'TAG-2', 'TAG-3', 'TAG-4', 'TAG-5'], daysHeld: 2 });
    expect(many.title).toBe('APR-2026-002 · 5 pieces came back at a different weight');
    expect(many.detail).toBe('TAG-1, TAG-2, TAG-3 and 2 more · waiting 2 days');
    expect(approvalReturnCard({ code: 'APR-2026-003', tags: ['TAG-9'], daysHeld: 1 }).detail).toBe('TAG-9 · waiting 1 day');
  });
  it('the overdue card counts the memos and names the most overdue ones with their due date and days over', () => {
    const one = approvalOverdueCard(1, [{ code: 'APR-2026-001', pieceCount: 2, dueDate: '2026-12-12', daysOver: 2 }]);
    expect(one.title).toBe('1 memo on approval is past its due date');
    expect(one.detail).toBe('APR-2026-001 · 2 pieces still out · due 12 Dec 2026 · 2 days over');
    const items = [1, 2, 3, 4].map((n) => ({ code: `APR-2026-00${n}`, pieceCount: 1, dueDate: '2026-12-13', daysOver: 1 }));
    const four = approvalOverdueCard(4, items);
    expect(four.title).toBe('4 memos on approval are past their due date');
    expect(four.detail).toBe(
      [1, 2, 3].map((n) => `APR-2026-00${n} · 1 piece still out · due 13 Dec 2026 · 1 day over`).join(' | ') + ' | and 1 more',
    );
  });
});
describe('grouping grams', () => {
  it('adds thousands separators to the whole part', () => {
    expect(groupGrams('1847.2000')).toBe('1,847.2000');
    expect(groupGrams('12.5000')).toBe('12.5000');
    expect(groupGrams('-1234567.0100')).toBe('-1,234,567.0100');
  });
});
