import { describe, expect, it } from 'vitest';
import { TAG_WEIGHT_DEFAULT_UNIT, TAG_WEIGHT_MESSAGES, tagWeightToUnits } from '../src/index.js';

describe('tagWeightToUnits', () => {
  it('defaults to milligrams', () => {
    expect(TAG_WEIGHT_DEFAULT_UNIT).toBe('mg');
  });
  it('converts the same 5 mg from every unit', () => {
    expect(tagWeightToUnits('5', 'mg')).toEqual({ ok: true, units: 50 });
    expect(tagWeightToUnits('0.005', 'g')).toEqual({ ok: true, units: 50 });
    expect(tagWeightToUnits('0.025', 'ct')).toEqual({ ok: true, units: 50 });
    expect(tagWeightToUnits('0.000005', 'kg')).toEqual({ ok: true, units: 50 });
  });
  it('accepts a tenth of a milligram and zero', () => {
    expect(tagWeightToUnits('0.5', 'mg')).toEqual({ ok: true, units: 5 });
    expect(tagWeightToUnits('0', 'mg')).toEqual({ ok: true, units: 0 });
    expect(tagWeightToUnits(' 12.50 ', 'mg')).toEqual({ ok: true, units: 125 });
  });
  it('refuses a figure finer than 0.0001 g instead of rounding it', () => {
    expect(tagWeightToUnits('0.05', 'mg')).toEqual({ ok: false, error: TAG_WEIGHT_MESSAGES.tooFine });
  });
  it('refuses empty, signed, exponent, comma and text input', () => {
    expect(tagWeightToUnits('', 'mg')).toEqual({ ok: false, error: TAG_WEIGHT_MESSAGES.enter });
    for (const bad of ['abc', '-1', '1e3', '5,0', '.5', '5.', '+5']) {
      expect(tagWeightToUnits(bad, 'mg')).toEqual({ ok: false, error: TAG_WEIGHT_MESSAGES.notNumber });
    }
  });
  it('refuses a figure past the safe integer range', () => {
    expect(tagWeightToUnits('99999999999999999999', 'kg')).toEqual({ ok: false, error: TAG_WEIGHT_MESSAGES.tooBig });
  });
});
