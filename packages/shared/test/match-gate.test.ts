import { describe, expect, it } from 'vitest';
/** The test runner's clock; shared compiles without DOM or Node types. */
declare const performance: { now(): number };
import {
  bandLine,
  evaluateGate,
  type GateWeight,
  halfStepsMgText,
  halfStepsToGrams,
  LAST_DIGIT_POLICY,
  lastDigitLine,
  MATCH_MESSAGES,
  mgText,
  PARCEL_MESSAGES,
  releaseButtonLabel,
  settlesNote,
  taggedLine,
  usualLine,
} from '../src/index.js';

/** BATCH-2026-044 as weighed: 485.5000 g gross, 38.2000 g stones, one weighing. */
const SAID: GateWeight[] = [{ grossUnits: 4_855_000, stoneUnits: 382_000 }];

/** `n` pieces adding up exactly to the given totals. */
const pieces = (n: number, grossUnits: number, stoneUnits: number): GateWeight[] => {
  const gross = Math.floor(grossUnits / n);
  const stone = Math.floor(stoneUnits / n);
  return Array.from({ length: n }, (_, i) =>
    i === 0 ? { grossUnits: grossUnits - gross * (n - 1), stoneUnits: stoneUnits - stone * (n - 1) } : { grossUnits: gross, stoneUnits: stone },
  );
};

const gate = (tags: GateWeight[], halfSteps = 13, expected = 12) => evaluateGate({ weighings: SAID, pieces: tags, expected, halfSteps });

describe('evaluateGate with a tag weight (EP-23-S15)', () => {
  const short = pieces(12, 4_855_000 - 50, 382_000);
  it('pieces plus the tag weight equal the parcel: exact', () => {
    const out = evaluateGate({ weighings: SAID, pieces: short, expected: 12, halfSteps: 13, tagUnits: 50 });
    expect(out.verdict).toBe('exact');
    expect(out.tags).toEqual({ gross: 4_855_000, stone: 382_000, net: 4_473_000 });
    expect(out.gap).toEqual({ gross: 0, stone: 0, net: 0 });
  });
  it('the same pieces without the tag weight are a mismatch of -50 and the stone gap stays 0', () => {
    const out = evaluateGate({ weighings: SAID, pieces: short, expected: 12, halfSteps: 13 });
    expect(out.verdict).toBe('mismatch');
    expect(out.gap).toEqual({ gross: -50, stone: 0, net: -50 });
    expect(evaluateGate({ weighings: SAID, pieces: short, expected: 12, halfSteps: 13, tagUnits: 0 })).toEqual(out);
  });
  it('stays incomplete until every item is tagged', () => {
    const out = evaluateGate({ weighings: SAID, pieces: short.slice(0, 9), expected: 12, halfSteps: 13, tagUnits: 50 });
    expect(out).toMatchObject({ verdict: 'incomplete', gap: null, worst: null });
  });
  it('refuses a negative or fractional tag weight', () => {
    expect(() => evaluateGate({ weighings: SAID, pieces: short, expected: 12, halfSteps: 13, tagUnits: -1 })).toThrow(RangeError);
    expect(() => evaluateGate({ weighings: SAID, pieces: short, expected: 12, halfSteps: 13, tagUnits: 0.5 })).toThrow(RangeError);
  });
});
describe('evaluateGate (EP-23-S2)', () => {
  it('S2 AC1: 9 of 12 tagged is incomplete, with the counts and no gaps', () => {
    const out = gate(pieces(9, 3_000_000, 200_000));
    expect(out).toMatchObject({ verdict: 'incomplete', tagged: 9, expected: 12, gap: null, worst: null });
  });

  it('incomplete with no weighings or nothing on the list', () => {
    expect(evaluateGate({ weighings: [], pieces: [], expected: 12, halfSteps: 0 }).verdict).toBe('incomplete');
    expect(evaluateGate({ weighings: SAID, pieces: [], expected: 0, halfSteps: 13 }).verdict).toBe('incomplete');
    expect(gate(pieces(13, 4_855_000, 382_000)).verdict).toBe('incomplete');
  });

  it('S2 AC2: tags equal to the weighing are exact, every gap 0', () => {
    const out = gate(pieces(12, 4_855_000, 382_000));
    expect(out).toMatchObject({ verdict: 'exact', gap: { gross: 0, stone: 0, net: 0 }, worst: 0, tagged: 12 });
    expect(out.said).toEqual({ gross: 4_855_000, stone: 382_000, net: 4_473_000 });
  });

  it('S2 AC3: 485.4996 g against 485.5000 g is −4/0/−4, last_digit inside 13 half-steps', () => {
    const out = gate(pieces(12, 4_854_996, 382_000));
    expect(out).toMatchObject({ verdict: 'last_digit', gap: { gross: -4, stone: 0, net: -4 }, worst: 4 });
  });

  it('S2 AC4: BATCH-2026-044 is −1380/0/−1380, mismatch', () => {
    const out = gate(pieces(12, 4_853_620, 382_000));
    expect(out).toMatchObject({ verdict: 'mismatch', gap: { gross: -1380, stone: 0, net: -1380 }, worst: 1380 });
  });

  it('S2 AC5: a stones-only gap above the ceiling is a mismatch', () => {
    const out = gate(pieces(12, 4_855_000, 382_020));
    expect(out).toMatchObject({ verdict: 'mismatch', gap: { gross: 0, stone: 20, net: -20 }, worst: 20 });
  });

  it('boundary: at 13 half-steps worst 6 is last_digit and 7 is mismatch', () => {
    expect(gate(pieces(12, 4_855_006, 382_000), 13).verdict).toBe('last_digit');
    expect(gate(pieces(12, 4_855_007, 382_000), 13).verdict).toBe('mismatch');
    expect(gate(pieces(12, 4_854_994, 382_000), 13).verdict).toBe('last_digit');
    expect(gate(pieces(12, 4_854_993, 382_000), 13).verdict).toBe('mismatch');
  });

  it('boundary: at 14 half-steps worst 7 is last_digit and 8 is mismatch', () => {
    expect(gate(pieces(12, 4_855_007, 382_000), 14).verdict).toBe('last_digit');
    expect(gate(pieces(12, 4_855_008, 382_000), 14).verdict).toBe('mismatch');
  });

  it('S3 AC2: BATCH-2026-046 (5 Bench weighings, 5 half-steps = 0.00025 g): bumps of 1 and 2 units are last_digit, 3 is mismatch', () => {
    expect(halfStepsToGrams(5)).toBe('0.00025');
    expect(gate(pieces(12, 4_855_001, 382_000), 5).verdict).toBe('last_digit');
    expect(gate(pieces(12, 4_855_002, 382_000), 5)).toMatchObject({ verdict: 'last_digit', gap: { gross: 2, stone: 0, net: 2 }, worst: 2 });
    expect(gate(pieces(12, 4_855_003, 382_000), 5)).toMatchObject({ verdict: 'mismatch', gap: { gross: 3, stone: 0, net: 3 }, worst: 3 });
    expect(gate(pieces(12, 4_854_998, 382_000), 5).verdict).toBe('last_digit');
    expect(gate(pieces(12, 4_854_997, 382_000), 5).verdict).toBe('mismatch');
  });
  it('S5 AC5: the treat_as_mismatch policy turns a last-digit gap into a mismatch; exact stays exact', () => {
    expect(LAST_DIGIT_POLICY).toBe('release_and_log');
    const input = { weighings: SAID, expected: 12, halfSteps: 13 };
    expect(evaluateGate({ ...input, pieces: pieces(12, 4_854_996, 382_000) }, 'treat_as_mismatch').verdict).toBe('mismatch');
    expect(evaluateGate({ ...input, pieces: pieces(12, 4_855_000, 382_000) }, 'treat_as_mismatch').verdict).toBe('exact');
  });

  it('evaluates 500 pieces under 100 ms', () => {
    const weighings = Array.from({ length: 20 }, () => ({ grossUnits: 250_000, stoneUnits: 10_000 }));
    const tags = pieces(500, 5_000_000, 200_000);
    evaluateGate({ weighings, pieces: tags, expected: 500, halfSteps: 520 });
    const start = performance.now();
    const out = evaluateGate({ weighings, pieces: tags, expected: 500, halfSteps: 520 });
    expect(performance.now() - start).toBeLessThan(100);
    expect(out.verdict).toBe('exact');
  });
});

describe('match gate sentences (EP-23)', () => {
  it('messages', () => {
    expect(MATCH_MESSAGES.stopped).toBe(PARCEL_MESSAGES.stopped);
    expect(MATCH_MESSAGES.tagEveryItem).toBe('Tag every item on the list first.');
    expect(MATCH_MESSAGES.weightsDisagree).toBe('The weights do not agree. Only the owner can clear this.');
  });

  it('milligrams with no float drift', () => {
    expect(mgText(1380)).toBe('138 mg');
    expect(mgText(4)).toBe('0.4 mg');
    expect(mgText(0)).toBe('0 mg');
    expect(mgText(-1380)).toBe('-138 mg');
    expect(mgText(3)).toBe('0.3 mg');
    expect(halfStepsMgText(13)).toBe('0.65 mg');
    expect(halfStepsMgText(400)).toBe('20 mg');
    expect(halfStepsMgText(1)).toBe('0.05 mg');
  });

  it('S2 AC3 last-digit line and the faint band', () => {
    expect(lastDigitLine(-4, 13)).toBe('Off by the last digit only · 0.4 mg, inside the 0.65 mg the scales could cause');
    expect(bandLine(13, 13)).toBe('The faint band is ±0.00065 g — all that 13 weighings of rounding could ever explain.');
    expect(bandLine(1, 1)).toBe('The faint band is ±0.00005 g — all that 1 weighing of rounding could ever explain.');
  });

  it('tagged, release and settlement lines', () => {
    expect(taggedLine(8, 12)).toBe('8 of 12 tagged');
    expect(releaseButtonLabel(12)).toBe('Release 12 pieces into stock');
    expect(releaseButtonLabel(1)).toBe('Release 1 piece into stock');
    expect(settlesNote('Mahesh Soni')).toBe("Releasing also closes Mahesh Soni's job and settles the gold issued against it.");
  });

  it('usual line against the last gaps', () => {
    expect(usualLine(-1380, [-300, -310, -320, -330, -300, -310])).toEqual({
      line: 'Today: 138 mg — over four times his usual.',
      notHisNormal: true,
    });
    expect(usualLine(-310, [-300, -310, -320])).toEqual({ line: 'Today: 31 mg — close to his usual.', notHisNormal: false });
    expect(usualLine(-1380, [-100])).toEqual({ line: 'Today: 138 mg — over 13 times his usual.', notHisNormal: true });
    expect(usualLine(-600, [-300])).toEqual({ line: 'Today: 60 mg — over two times his usual.', notHisNormal: true });
    expect(usualLine(-1380, [])).toEqual({ line: MATCH_MESSAGES.noEarlierParcels, notHisNormal: false });
    // Every earlier parcel exact: any gap today is not his normal; none today is.
    expect(usualLine(-1380, [0, 0, 0, 0, 0, 0])).toEqual({ line: 'Today: 138 mg — his earlier parcels all weighed up.', notHisNormal: true });
    expect(usualLine(10, [0, 0])).toEqual({ line: 'Today: 1 mg — his earlier parcels all weighed up.', notHisNormal: true });
    expect(usualLine(0, [0, 0])).toEqual({ line: 'Today: 0 mg — close to his usual.', notHisNormal: false });
  });
});
