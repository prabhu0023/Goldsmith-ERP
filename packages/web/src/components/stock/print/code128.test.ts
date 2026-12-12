import { describe, expect, it } from 'vitest';
import { CODE128_PATTERNS, code128Bars, code128Checksum, code128Values } from './code128';

/** Reads bars back into text: bars -> run widths -> symbol values -> checksum check -> characters. */
function decode(bars: { x: number; width: number }[], modules: number): string {
  const widths: number[] = [];
  let cursor = 0;
  for (const bar of bars) {
    if (bar.x > cursor) widths.push(bar.x - cursor);
    widths.push(bar.width);
    cursor = bar.x + bar.width;
  }
  expect(cursor).toBe(modules);
  const digits = widths.join('');
  const values: number[] = [];
  let at = 0;
  while (at < digits.length) {
    const width = digits.length - at === 7 ? 7 : 6;
    const value = CODE128_PATTERNS.indexOf(digits.slice(at, at + width));
    expect(value).toBeGreaterThanOrEqual(0);
    values.push(value);
    at += width;
  }
  expect(values[0]).toBe(104);
  expect(values[values.length - 1]).toBe(106);
  const data = values.slice(1, -2);
  const check = values[values.length - 2];
  const sum = data.reduce((total, value, i) => total + (i + 1) * value, 104);
  expect(check).toBe(sum % 103);
  return data.map((value) => String.fromCharCode(value + 32)).join('');
}

describe('code128Checksum', () => {
  it('matches the published PJJ123C example, which starts with Start A (103) where this encoder uses Start B (104)', () => {
    const sum = [...'PJJ123C'].reduce((total, ch, i) => total + (i + 1) * (ch.charCodeAt(0) - 32), 0);
    expect((103 + sum) % 103).toBe(54);
    expect(code128Checksum('PJJ123C')).toBe(55);
  });
  it('is 42 for TAG-9101 (866 mod 103)', () => {
    expect(104 + 52 + 66 + 117 + 52 + 125 + 102 + 112 + 136).toBe(866);
    expect(code128Checksum('TAG-9101')).toBe(42);
  });
});

describe('code128Values', () => {
  it('writes start B, the characters, the checksum and the stop', () => {
    expect(code128Values('TAG-9101')).toEqual([104, 52, 33, 39, 13, 25, 17, 16, 17, 42, 106]);
  });
});

describe('CODE128_PATTERNS', () => {
  it('has 107 distinct patterns of the right total width', () => {
    expect(CODE128_PATTERNS).toHaveLength(107);
    expect(new Set(CODE128_PATTERNS).size).toBe(107);
    CODE128_PATTERNS.forEach((p, value) => {
      const digits = p.split('').map(Number);
      expect(digits).toHaveLength(value === 106 ? 7 : 6);
      expect(digits.reduce((a, b) => a + b, 0)).toBe(value === 106 ? 13 : 11);
    });
  });
  it('has the start B pattern', () => {
    expect(CODE128_PATTERNS[104]).toBe('211214');
  });
});

describe('code128Bars', () => {
  it('is 123 modules wide for TAG-9101', () => {
    expect(code128Bars('TAG-9101').modules).toBe(11 * 10 + 13);
  });
  it('starts at 0, ends at the last module and never lets two bars touch', () => {
    const { bars, modules } = code128Bars('TAG-9101');
    expect(bars[0].x).toBe(0);
    const last = bars[bars.length - 1];
    expect(last.x + last.width).toBe(modules);
    for (let i = 1; i < bars.length; i += 1) {
      expect(bars[i].x).toBeGreaterThan(bars[i - 1].x + bars[i - 1].width);
    }
  });
  it.each(['TAG-9101', 'TAG-8841', 'a b~'])('round-trips %s through a decoder', (text) => {
    const { bars, modules } = code128Bars(text);
    expect(decode(bars, modules)).toBe(text);
  });
  it.each([[''], ['TAG-\u00e9'], ['TAG\n1']])('refuses %j', (text) => {
    expect(() => code128Bars(text)).toThrow(RangeError);
    expect(() => code128Values(text)).toThrow(RangeError);
    expect(() => code128Checksum(text)).toThrow(RangeError);
  });
});
