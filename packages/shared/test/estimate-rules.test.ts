import { describe, expect, it } from 'vitest';
import {
  ADD_ON_SOURCES,
  buildEstimateLine,
  ESTIMATE_MESSAGES,
  ESTIMATE_STATUSES,
  type EstimatePieceFacts,
  estimateApprovalCodePrefix,
  estimateCodePrefix,
  estimateTotals,
  HALLMARK_CHARGE_PAISE,
  missingStoneRates,
} from '../src/index.js';

const rates = new Map([
  ['INC-001', 50_000],
  ['INC-002', 70_000],
  ['INC-003', 120_000],
]);
const piece = (over: Partial<EstimatePieceFacts> = {}): EstimatePieceFacts => ({
  grossUnits: 708_200,
  stoneUnits: 0,
  fineness: 916,
  hasHuid: false,
  stones: [],
  ...over,
});

describe('estimate rules', () => {
  it('names the statuses and the add-on sources', () => {
    expect(ESTIMATE_STATUSES).toEqual(['pending', 'approved', 'sold']);
    expect(ADD_ON_SOURCES).toEqual(['customer', 'none']);
  });

  it('builds the code prefixes from the shop date and refuses a bad date', () => {
    expect(estimateCodePrefix('2026-12-25')).toBe('EST-2026');
    expect(estimateApprovalCodePrefix('2027-01-01')).toBe('EA-2027');
    expect(() => estimateCodePrefix('25-12-2026')).toThrow();
    expect(() => estimateApprovalCodePrefix('2026')).toThrow();
  });

  it('says the sentences the screens and the api share', () => {
    expect(ESTIMATE_MESSAGES.noPieces).toBe('Add the pieces for the estimate.');
    expect(ESTIMATE_MESSAGES.noPurity('TAG-1')).toBe('TAG-1 has no purity set, so its touch is unknown.');
    expect(ESTIMATE_MESSAGES.missingRates('Ravi', ['Ruby'])).toBe("Set Ravi's rate for Ruby on the customer record before making this estimate.");
    expect(ESTIMATE_MESSAGES.missingRates('Ravi', ['Ruby', 'Emerald', 'Pearl'])).toBe(
      "Set Ravi's rate for Ruby, Emerald and Pearl on the customer record before making this estimate.",
    );
    expect(ESTIMATE_MESSAGES.ownEstimate).toBe('You made this estimate, so someone else has to approve it.');
    expect(ESTIMATE_MESSAGES.mustSellAll('EST-2026-001')).toBe('The sale must list exactly the pieces of EST-2026-001.');
  });

  it('a 22K piece of 70.8200 g net with add-on 7.4 has touch 91.6, charged 99 and fine gold 70.1118 g', () => {
    const line = buildEstimateLine(piece(), { addOnBp: 740, stoneRates: rates });
    expect(line).toMatchObject({ netUnits: 708_200, touchBp: 9160, addOnBp: 740, addOnSource: 'customer', chargedBp: 9900, fineUnits: 701_118 });
  });

  it('an 18K piece gets charged touch 82.4', () => {
    const line = buildEstimateLine(piece({ fineness: 750 }), { addOnBp: 740, stoneRates: rates });
    expect(line).toMatchObject({ touchBp: 7500, chargedBp: 8240, fineUnits: 583_557 });
  });

  it('no figure gives add-on 0 with source none, and a stored 0 is the customer source', () => {
    expect(buildEstimateLine(piece(), { addOnBp: null, stoneRates: rates })).toMatchObject({ addOnBp: 0, addOnSource: 'none', chargedBp: 9160 });
    expect(buildEstimateLine(piece(), { addOnBp: 0, stoneRates: rates })).toMatchObject({ addOnBp: 0, addOnSource: 'customer', chargedBp: 9160 });
  });

  it('net weight is gross minus stones and fine gold rounds half-up at four decimals', () => {
    expect(buildEstimateLine(piece({ grossUnits: 1_089_300 }), { addOnBp: 740, stoneRates: rates }).fineUnits).toBe(1_078_407);
    expect(buildEstimateLine(piece({ grossUnits: 1_000_000, stoneUnits: 291_800 }), { addOnBp: 740, stoneRates: rates }).netUnits).toBe(708_200);
    // 10 units at 95.00 is 9.5 units, which rounds up to 10.
    expect(buildEstimateLine(piece({ grossUnits: 10, fineness: 950 }), { addOnBp: null, stoneRates: rates }).fineUnits).toBe(10);
    expect(buildEstimateLine(piece({ grossUnits: 5 }), { addOnBp: 740, stoneRates: rates }).fineUnits).toBe(5);
  });

  it('stone amounts come from the customer rates: 5397.00 and 2816.00 from the sample sheet; a stone of weight 0 carries no amount', () => {
    const first = buildEstimateLine(
      piece({
        stones: [
          { typeKey: 'INC-001', type: 'Pearl', weightUnits: 73_500 },
          { typeKey: 'INC-002', type: 'Ruby', weightUnits: 24_600 },
          { typeKey: 'INC-003', type: 'Emerald', weightUnits: 0 },
        ],
      }),
      { addOnBp: 740, stoneRates: rates },
    );
    expect(first.stones).toEqual([
      { type: 'Pearl', weightUnits: 73_500, ratePaise: 50_000, amountPaise: 367_500 },
      { type: 'Ruby', weightUnits: 24_600, ratePaise: 70_000, amountPaise: 172_200 },
    ]);
    expect(first.stoneAmountPaise).toBe(539_700);
    const second = buildEstimateLine(
      piece({
        stones: [
          { typeKey: 'INC-001', type: 'Pearl', weightUnits: 32_700 },
          { typeKey: 'INC-002', type: 'Ruby', weightUnits: 13_100 },
          { typeKey: 'INC-003', type: 'Emerald', weightUnits: 2_200 },
        ],
      }),
      { addOnBp: 740, stoneRates: rates },
    );
    expect(second.stoneAmountPaise).toBe(281_600);
  });

  it('a rate of 0 is a rate, and a used stone type with no rate throws (the api refuses first)', () => {
    const zero = new Map([['INC-002', 0]]);
    const stone = { typeKey: 'INC-002', type: 'Ruby', weightUnits: 10_000 };
    expect(buildEstimateLine(piece({ stones: [stone] }), { addOnBp: null, stoneRates: zero }).stoneAmountPaise).toBe(0);
    expect(() => buildEstimateLine(piece({ stones: [stone] }), { addOnBp: null, stoneRates: new Map() })).toThrow();
  });

  it('lists each used stone type with no rate once, in the order met', () => {
    const stones = [
      { typeKey: 'INC-002', type: 'Ruby', weightUnits: 1 },
      { typeKey: 'INC-001', type: 'Pearl', weightUnits: 1 },
      { typeKey: 'INC-002', type: 'Ruby', weightUnits: 5 },
      { typeKey: 'INC-003', type: 'Emerald', weightUnits: 0 },
    ];
    expect(missingStoneRates(stones, new Map())).toEqual(['Ruby', 'Pearl']);
    expect(missingStoneRates(stones, new Map([['INC-002', 0]]))).toEqual(['Pearl']);
    expect(missingStoneRates([], new Map())).toEqual([]);
  });

  it('the hallmark charge is 25.00 for a piece with a HUID and nothing without', () => {
    expect(HALLMARK_CHARGE_PAISE).toBe(2500);
    expect(buildEstimateLine(piece({ hasHuid: true }), { addOnBp: null, stoneRates: rates }).hallmarkPaise).toBe(2500);
    expect(buildEstimateLine(piece(), { addOnBp: null, stoneRates: rates }).hallmarkPaise).toBe(0);
  });

  it('the totals are integer sums of the rounded lines, never a recomputation from the total net weight', () => {
    const lines = [
      buildEstimateLine(piece({ grossUnits: 5, hasHuid: true }), { addOnBp: 740, stoneRates: rates }),
      buildEstimateLine(piece({ grossUnits: 5 }), { addOnBp: 740, stoneRates: rates }),
      buildEstimateLine(piece({ grossUnits: 5 }), { addOnBp: 740, stoneRates: rates }),
    ];
    expect(estimateTotals(lines)).toMatchObject({
      count: 3,
      grossUnits: 15,
      stoneUnits: 0,
      netUnits: 15,
      fineUnits: 15,
      hallmarkPieces: 1,
      hallmarkPaise: 2500,
      stoneAmountPaise: 0,
    });
    // Each line is 0.4 units and rounds to 0, so the sum is 0; from the total net weight (2 units at 40.00) it would round to 1.
    const halves = estimateTotals([
      buildEstimateLine(piece({ grossUnits: 1, fineness: 400 }), { addOnBp: null, stoneRates: rates }),
      buildEstimateLine(piece({ grossUnits: 1, fineness: 400 }), { addOnBp: null, stoneRates: rates }),
    ]);
    expect(halves).toMatchObject({ netUnits: 2, fineUnits: 0 });
  });

  it('an empty sheet has all totals at 0', () => {
    expect(estimateTotals([])).toEqual({
      count: 0,
      grossUnits: 0,
      stoneUnits: 0,
      netUnits: 0,
      fineUnits: 0,
      stoneAmountPaise: 0,
      hallmarkPieces: 0,
      hallmarkPaise: 0,
    });
  });
});
