import { describe, expect, it } from 'vitest';

/** The test runner's clock; shared compiles without DOM or Node types. */
declare const performance: { now(): number };
import {
  capacityText,
  capacityWarning,
  capacityWarningUnits,
  ceilingFromRegistry,
  halfStepsToGrams,
  parseCounter,
  parseScaleFields,
  pickerDefault,
  type RegistryScale,
  SCALE_MESSAGES,
  scaleInUseSentence,
  scaleOptionLabel,
  trimGrams,
  withinCeiling,
} from '../src/index.js';

const BENCH: RegistryScale = {
  id: 'SC-BENCH',
  name: 'Bench balance',
  readabilityUnits: 1,
  capacityUnits: 6_000_000,
  status: 'active',
};
const PLAT: RegistryScale = {
  id: 'SC-PLAT',
  name: 'Platform scale',
  readabilityUnits: 100,
  capacityUnits: 300_000_000,
  status: 'active',
};
const OLD: RegistryScale = { id: 'SC-OLD', name: 'Old balance', readabilityUnits: 10, capacityUnits: 2_000_000, status: 'retired' };
const SCALES = [BENCH, PLAT, OLD];
const on = (scaleId: string, n: number) => Array.from({ length: n }, () => ({ scaleId }));

function ceilingOf(weighings: { scaleId: string }[]) {
  const out = ceilingFromRegistry(weighings, SCALES);
  if (!out.ok) throw new Error(`unknown scale at ${out.index}`);
  return out.ceiling;
}

describe('scale registry rules (EP-14)', () => {
  it('uses the exact unknown-scale sentence', () => {
    expect(SCALE_MESSAGES.unknownScale).toBe('Pick the scale this was weighed on.');
  });

  it('shows half-steps exactly: a fifth decimal only for an odd count (G10)', () => {
    expect(halfStepsToGrams(13)).toBe('0.00065');
    expect(halfStepsToGrams(400)).toBe('0.0200');
    expect(halfStepsToGrams(640)).toBe('0.0320');
    expect(halfStepsToGrams(0)).toBe('0.0000');
    expect(() => halfStepsToGrams(1.5)).toThrow(RangeError);
  });

  it('trims trailing zeros', () => {
    expect(trimGrams('0.0100')).toBe('0.01');
    expect(trimGrams('600.0000')).toBe('600');
    expect(trimGrams('0.00005')).toBe('0.00005');
  });

  describe('ceiling from the registry (S10)', () => {
    it('AC1: 13 weighings on the bench balance give 0.00065 g', () => {
      const c = ceilingOf(on('SC-BENCH', 13));
      expect(c.halfSteps).toBe(13);
      expect(c.ceilingG).toBe('0.00065');
      expect(c.weighings).toBe(13);
      expect(c.line.startsWith('13 weighings × ½ × 0.0001 g')).toBe(true);
      expect(c.line).toBe('13 weighings × ½ × 0.0001 g = 0.00065 g');
    });

    it('AC2: one platform weighing plus 300 bench weighings give 0.0200 g', () => {
      const c = ceilingOf([...on('SC-PLAT', 1), ...on('SC-BENCH', 300)]);
      expect(c.halfSteps).toBe(400);
      expect(c.ceilingG).toBe('0.0200');
      expect(c.line).toContain('300 × 0.00005 + 1 × 0.005');
      expect(c.rows.map((r) => [r.scaleId, r.count, r.halfSteps])).toEqual([
        ['SC-BENCH', 300, 300],
        ['SC-PLAT', 1, 100],
      ]);
    });

    it('AC3: 320 bench weighings give 0.0160 g', () => {
      expect(ceilingOf(on('SC-BENCH', 320)).ceilingG).toBe('0.0160');
    });

    it('AC4: an unknown scale fails at its index', () => {
      expect(ceilingFromRegistry([{ scaleId: 'SC-BENCH' }, { scaleId: 'SC-NOPE' }], SCALES)).toEqual({
        ok: false,
        index: 1,
        scaleId: 'SC-NOPE',
      });
    });

    it('counts a retired scale, so old weighings stay valid', () => {
      expect(ceilingOf(on('SC-OLD', 3)).halfSteps).toBe(30);
    });

    it('says so when there are no weighings', () => {
      const c = ceilingOf([]);
      expect(c).toMatchObject({ halfSteps: 0, ceilingG: '0.0000', line: 'No weighings yet', rows: [] });
    });

    it('AC6: 500 weighings take under 10 ms', () => {
      const weighings = [...on('SC-BENCH', 480), ...on('SC-PLAT', 20)];
      ceilingFromRegistry(weighings, SCALES);
      const start = performance.now();
      const out = ceilingFromRegistry(weighings, SCALES);
      expect(performance.now() - start).toBeLessThan(10);
      expect(out.ok).toBe(true);
    });

    it('compares 2 × |gap| with the half-steps (G10)', () => {
      expect(withinCeiling(6, 13)).toBe(true);
      expect(withinCeiling(7, 13)).toBe(false);
      expect(withinCeiling(-6, 13)).toBe(true);
      expect(withinCeiling(0, 0)).toBe(true);
    });
  });

  describe('capacity warning (S11)', () => {
    it('AC1: 612.3400 g on the bench balance names its capacity', () => {
      expect(capacityWarning(BENCH, '612.3400')).toBe('The bench balance takes up to 600 g.');
    });

    it('AC2: at or below capacity there is no warning', () => {
      expect(capacityWarning(BENCH, '599.9999')).toBeNull();
      expect(capacityWarning(BENCH, '600.0000')).toBeNull();
    });

    it('AC3: the platform scale takes 612.3400 g', () => {
      expect(capacityWarning(PLAT, '612.3400')).toBeNull();
    });

    it('AC5: a raised capacity is used', () => {
      expect(capacityWarning({ ...BENCH, capacityUnits: 6_500_000 }, '612.3400')).toBeNull();
    });

    it('ignores text that is not a weight', () => {
      expect(capacityWarning(BENCH, '61a')).toBeNull();
      expect(capacityWarningUnits(BENCH, 6_000_001)).toBe('The bench balance takes up to 600 g.');
    });

    it('writes capacities in g or kg', () => {
      expect(capacityText(6_000_000)).toBe('600 g');
      expect(capacityText(300_000_000)).toBe('30 kg');
      expect(capacityText(2_500)).toBe('0.25 g');
    });
  });

  describe('picker (S2, S9)', () => {
    it('defaults to the remembered scale while it is active, else the first active one', () => {
      expect(pickerDefault(['SC-BENCH', 'SC-PLAT'], 'SC-PLAT')).toBe('SC-PLAT');
      expect(pickerDefault(['SC-BENCH', 'SC-PLAT'], 'SC-OLD')).toBe('SC-BENCH');
      expect(pickerDefault(['SC-BENCH', 'SC-PLAT'], null)).toBe('SC-BENCH');
      expect(pickerDefault([], 'SC-PLAT')).toBeUndefined();
    });

    it('labels an option with its readability', () => {
      expect(scaleOptionLabel('Bench balance', 1)).toBe('Bench balance · 0.0001 g');
      expect(scaleOptionLabel('Platform scale', 100)).toBe('Platform scale · 0.01 g');
    });
  });
  describe('the fields the owner types (EP-14-S3)', () => {
    const fields = { name: 'Counter 2 balance', readability: '0.001', capacity: '200' };
    it('AC1: 0.001 g up to 200 g is 10 and 2000000 units, and the name is trimmed', () => {
      expect(parseScaleFields({ ...fields, name: '  Counter 2 balance ' })).toEqual({
        ok: true,
        name: 'Counter 2 balance',
        readabilityUnits: 10,
        capacityUnits: 2_000_000,
      });
    });
    it('AC2: an empty name or one of spaces is "Name the scale."', () => {
      for (const name of ['', '   ']) {
        expect(parseScaleFields({ ...fields, name })).toEqual({ ok: false, field: 'name', message: 'Name the scale.' });
      }
      expect(parseScaleFields({ ...fields, name: 'x'.repeat(81) })).toMatchObject({ ok: false, field: 'name', message: SCALE_MESSAGES.nameLong });
    });
    it('AC3: 0, negative, empty or not a number is "Enter the smallest step the scale reads."', () => {
      for (const readability of ['0', '0.0000', '-0.001', '', ' ', 'abc', '0,001', '.5']) {
        expect(parseScaleFields({ ...fields, readability }), readability).toEqual({
          ok: false,
          field: 'readability',
          message: 'Enter the smallest step the scale reads.',
        });
      }
    });
    it('AC4: 0, negative or empty is "Enter the heaviest load the scale can take, in grams."', () => {
      for (const capacity of ['0', '-1', '', 'heavy']) {
        expect(parseScaleFields({ ...fields, capacity }), capacity).toEqual({
          ok: false,
          field: 'capacity',
          message: 'Enter the heaviest load the scale can take, in grams.',
        });
      }
    });
    it('AC5: more than four decimals is refused, not rounded', () => {
      expect(parseScaleFields({ ...fields, readability: '0.00005' })).toEqual({
        ok: false,
        field: 'readability',
        message: SCALE_MESSAGES.readabilityDecimals,
      });
      expect(parseScaleFields({ ...fields, capacity: '600.00001' })).toMatchObject({ ok: false, field: 'capacity', message: SCALE_MESSAGES.capacityDecimals });
    });
    it('checks the name first, then the smallest step, then the heaviest load', () => {
      expect(parseScaleFields({ name: '', readability: '0', capacity: '0' })).toMatchObject({ field: 'name' });
      expect(parseScaleFields({ name: 'x', readability: '0', capacity: '0' })).toMatchObject({ field: 'readability' });
    });
  });
  describe('the refusal for a scale in use (EP-14-S6 AC3, S7)', () => {
    it('names one open parcel', () => {
      expect(scaleInUseSentence('Bench balance', ['BATCH-2026-044'], 'readability')).toBe(
        'Bench balance is used by open parcel BATCH-2026-044. Change its smallest step once it is released.',
      );
    });
    it('names several and counts the rest after five', () => {
      expect(scaleInUseSentence('Bench balance', ['B-1', 'B-2', 'B-3'], 'retire')).toBe(
        'Bench balance is used by open parcels B-1, B-2 and B-3. Retire it once they are released.',
      );
      expect(scaleInUseSentence('Bench balance', ['B-1', 'B-2', 'B-3', 'B-4', 'B-5', 'B-6'], 'retire')).toBe(
        'Bench balance is used by open parcels B-1, B-2, B-3, B-4, B-5 and 1 more. Retire it once they are released.',
      );
    });
  });
  describe('the counter a scale sits at (EP-14-S8)', () => {
    it('trims text, keeps null to clear, and refuses blank or over 40 characters', () => {
      expect(parseCounter('  Counter 2 ')).toEqual({ ok: true, counterKey: 'Counter 2' });
      expect(parseCounter(null)).toEqual({ ok: true, counterKey: null });
      expect(parseCounter('  ')).toEqual({ ok: false, message: SCALE_MESSAGES.counter });
      expect(parseCounter('x'.repeat(41))).toEqual({ ok: false, message: SCALE_MESSAGES.counterLong });
      expect(parseCounter('x'.repeat(40)).ok).toBe(true);
    });
  });
});
