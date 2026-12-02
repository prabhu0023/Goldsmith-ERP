import { describe, expect, it } from 'vitest';

/** The test runner's clock; shared compiles without DOM or Node types. */
declare const performance: { now(): number };
import {
  capacityText,
  capacityWarning,
  capacityWarningUnits,
  ceilingFromRegistry,
  halfStepsToGrams,
  pickerDefault,
  type RegistryScale,
  SCALE_MESSAGES,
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
});
