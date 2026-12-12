import { PROTOTYPE_INCLUSION_TYPES } from '@goldsmith/shared';
import { describe, expect, it } from 'vitest';
import { TAG_CONFIG } from './tag-config';
import { formatTagWeight, stoneWeights } from './tag-format';
const fmt = (g: string) => formatTagWeight(g, 3, '.000');
describe('formatTagWeight', () => {
  it.each([
    ['12424.0000', '12424.000'],
    ['48.6500', '48.650'],
    ['0.0005', '0.001'],
    ['0.0004', '.000'],
    ['0.2500', '0.250'],
    ['99999.9999', '100000.000'],
    ['7', '7.000'],
    ['0.0000', '.000'],
  ])('formats %s as %s', (input, expected) => {
    expect(fmt(input)).toBe(expected);
  });
  it('prints the zero text it is given', () => {
    expect(formatTagWeight('0.0000', 3, '0.000')).toBe('0.000');
  });
  it.each(['', 'abc', '-1.0000', '1.23456', '1,5', '.5', '1.'])('returns %j unchanged', (input) => {
    expect(fmt(input)).toBe(input);
  });
});
describe('stoneWeights', () => {
  const rows = [
    { type: 'Stones', weightG: '7.0600' },
    { type: '  white  STONE / ad ', weightG: '0.1234' },
    { type: 'White stone / AD', weightG: '0.0001' },
    { type: 'Lab beads', weightG: '1.5000' },
    { type: 'Lab stones', weightG: '0.0000' },
    { type: 'Kundan weight', weightG: '2.5000' },
    { type: 'Uncut', weightG: '0.7500' },
    { type: 'Kemp', weightG: '3.0000' },
  ];
  const cells = stoneWeights(rows, TAG_CONFIG.stoneFields);
  it('lists every left and right field, zero as the zero text', () => {
    expect(cells.left.map((c) => c.abbr)).toEqual(['SW', 'KW', 'PW', 'BW', 'EW']);
    expect(cells.right.map((c) => c.abbr)).toEqual(['RW', 'WS/AD', 'CW']);
    expect(cells.left[0]).toEqual({ abbr: 'SW', text: '7.060' });
    expect(cells.left[1]).toEqual({ abbr: 'KW', text: '2.500' });
  });
  it('sums rows of one type by name, ignoring case and spacing', () => {
    expect(cells.right[1]).toEqual({ abbr: 'WS/AD', text: '0.124' });
  });
  it('lists only non-zero extra fields', () => {
    expect(cells.extra).toEqual([
      { abbr: 'LSB', text: '1.500' },
      { abbr: 'Un wt', text: '0.750' },
    ]);
  });
  it('does not print a type no field names', () => {
    const all = [...cells.left, ...cells.right, ...cells.extra];
    expect(all.some((c) => c.text === '3.000')).toBe(false);
  });
});
describe('stone field coverage', () => {
  // A stone type with no field would drop off the printed tag silently. Add one to this list only on purpose.
  const deliberatelyUnprinted: readonly string[] = [];
  const key = (name: string) => name.replace(/\s+/g, '').toLowerCase();
  it('maps every seeded stone type to a field or lists it as deliberately unprinted', () => {
    const mapped = new Set(TAG_CONFIG.stoneFields.map((f) => key(f.stoneType)));
    for (const { name } of PROTOTYPE_INCLUSION_TYPES) {
      expect(mapped.has(key(name)) || deliberatelyUnprinted.map(key).includes(key(name)), name).toBe(true);
    }
  });
});
