import { describe, expect, it } from 'vitest';
import type { ReferenceEntry } from '../reference/ReferencePicker';
import { isKundanStyle, slipRows, slipTotal, slipTypes, visibleTypes } from './stone-slip';

const entry = (id: string, name: string, over: Partial<ReferenceEntry> = {}) =>
  ({ id, name, status: 'active', sortOrder: 1, version: 1, unit: 'g', kundanOnly: false, ...over }) as ReferenceEntry;
const TYPES = slipTypes([entry('INC-1', 'Stones'), entry('INC-2', 'Pearls'), entry('INC-3', 'Real ruby', { kundanOnly: true }), entry('INC-4', 'Old ct', { unit: 'ct' })]);

describe('stone slip', () => {
  it('lists gram types only and hides Kundan-only lines for other styles', () => {
    expect(TYPES.map((t) => t.name)).toEqual(['Stones', 'Pearls', 'Real ruby']);
    expect(visibleTypes(TYPES, false).map((t) => t.name)).toEqual(['Stones', 'Pearls']);
    expect(visibleTypes(TYPES, true)).toHaveLength(3);
  });
  it('knows the Kundan style by name', () => {
    expect(isKundanStyle(' Kundan ')).toBe(true);
    expect(isKundanStyle('Polki')).toBe(false);
    expect(isKundanStyle(undefined)).toBe(false);
  });
  it('sums only filled, shown lines', () => {
    const v = { 'INC-1': '4.1000', 'INC-2': '2.0000', 'INC-3': '1.0000' };
    expect(slipTotal(TYPES, v, false)).toBe('6.1000');
    expect(slipTotal(TYPES, v, true)).toBe('7.1000');
    expect(slipRows(TYPES, v, false)).toEqual([
      { inclusionTypeId: 'INC-1', label: 'Stones', weightG: '4.1000' },
      { inclusionTypeId: 'INC-2', label: 'Pearls', weightG: '2.0000' },
    ]);
  });
  it('adds the wax for a Kundan piece only', () => {
    const v = { 'INC-1': '4.1000', 'INC-3': '1.0000' };
    expect(slipTotal(TYPES, v, true, '1.2500')).toBe('6.3500');
    expect(slipTotal(TYPES, v, false, '1.2500')).toBe('4.1000');
    expect(slipTotal(TYPES, v, true, 'x')).toBeNull();
  });
  it('an empty slip is zero and a bad figure gives null', () => {
    expect(slipTotal(TYPES, {}, false)).toBe('0.0000');
    expect(slipTotal(TYPES, { 'INC-1': 'abc' }, false)).toBeNull();
  });
});
