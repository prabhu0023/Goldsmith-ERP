import { describe, expect, it } from 'vitest';
import {
  chargedTouchBp,
  FINE_GOLD_DECIMALS,
  fineGoldUnits,
  HALLMARK_CHARGE_PAISE,
  parseRupees,
  parseTouchPoints,
  rupeesText,
  stoneAmountPaise,
  TOUCH_MESSAGES,
  touchBpOfFineness,
  touchText,
  unitsToGrams,
} from '../src/index.js';
describe('touch points', () => {
  it.each([
    ['7.4', 740],
    ['7.40', 740],
    ['7', 700],
    ['0', 0],
    ['-0', 0],
    ['-2.5', -250],
    ['+3.25', 325],
    ['100', 10000],
    ['-100', -10000],
    [' 7.4 ', 740],
  ])('reads %j as %i basis points', (text, bp) => {
    expect(parseTouchPoints(text)).toEqual({ ok: true, bp });
  });
  it.each(['', 'abc', '7.', '.5', '7.123', '100.01', '-100.01', '1000', '7,4', '--1', '7 4'])('refuses %j', (text) => {
    expect(parseTouchPoints(text)).toEqual({ ok: false, error: TOUCH_MESSAGES.touchPoints });
  });
  it.each([
    [9900, '99'],
    [8240, '82.4'],
    [9160, '91.6'],
    [7500, '75'],
    [740, '7.4'],
    [905, '9.05'],
    [0, '0'],
    [-250, '-2.5'],
  ])('writes %i as %j', (bp, text) => {
    expect(touchText(bp)).toBe(text);
  });
  it('round-trips every figure from -100 to 100 in steps of 0.01', () => {
    for (let bp = -10000; bp <= 10000; bp += 1) {
      expect(parseTouchPoints(touchText(bp))).toEqual({ ok: true, bp });
    }
  });
});
describe('rupees', () => {
  it.each([
    ['500', 50000],
    ['1250.5', 125050],
    ['1250.50', 125050],
    ['0', 0],
    ['0.05', 5],
    [' 700 ', 70000],
  ])('reads %j as %i paise', (text, paise) => {
    expect(parseRupees(text)).toEqual({ ok: true, paise });
  });
  it.each(['', '-5', '+5', '5.', '.5', '5.123', 'five', '1,000', '1e3', '9999999999999'])('refuses %j', (text) => {
    expect(parseRupees(text)).toEqual({ ok: false, error: TOUCH_MESSAGES.rupees });
  });
  it.each([
    [539700, '5397.00'],
    [281600, '2816.00'],
    [50000, '500.00'],
    [5, '0.05'],
    [0, '0.00'],
    [125050, '1250.50'],
  ])('writes %i paise as %j', (paise, text) => {
    expect(rupeesText(paise)).toBe(text);
  });
  it('round-trips', () => {
    for (const paise of [0, 1, 99, 100, 2500, 125050, 99999999]) expect(parseRupees(rupeesText(paise))).toEqual({ ok: true, paise });
  });
});
describe('charged touch', () => {
  it('reads the touch of a purity from its fineness', () => {
    expect(touchBpOfFineness(916)).toBe(9160);
    expect(touchBpOfFineness(750)).toBe(7500);
  });
  it('22K (916) plus a 7.4 add-on is 99', () => {
    expect(chargedTouchBp(touchBpOfFineness(916), 740)).toBe(9900);
    expect(touchText(chargedTouchBp(touchBpOfFineness(916), 740))).toBe('99');
  });
  it('18K (750) plus a 7.4 add-on is 82.4', () => {
    expect(chargedTouchBp(touchBpOfFineness(750), 740)).toBe(8240);
    expect(touchText(chargedTouchBp(touchBpOfFineness(750), 740))).toBe('82.4');
  });
  it('a negative add-on lowers it', () => {
    expect(chargedTouchBp(9160, -160)).toBe(9000);
  });
});
describe('fine gold', () => {
  it('keeps four decimals of a gram and a hallmark charge of 25.00', () => {
    expect(FINE_GOLD_DECIMALS).toBe(4);
    expect(HALLMARK_CHARGE_PAISE).toBe(2500);
  });
  it('70.8200 g at 99 is 70.1118 g', () => {
    expect(fineGoldUnits(708200, 9900)).toBe(701118);
    expect(unitsToGrams(701118)).toBe('70.1118');
  });
  it('108.9300 g at 99 is 107.8407 g', () => {
    expect(fineGoldUnits(1089300, 9900)).toBe(1078407);
    expect(unitsToGrams(1078407)).toBe('107.8407');
  });
  it('rounds half-up at the fourth decimal', () => {
    expect(fineGoldUnits(5, 9900)).toBe(5);
    expect(fineGoldUnits(1, 5000)).toBe(1);
    expect(fineGoldUnits(1, 4999)).toBe(0);
    expect(fineGoldUnits(3, 5000)).toBe(2);
    expect(fineGoldUnits(0, 9900)).toBe(0);
  });
  it('is the same as exact arithmetic on a float-unfriendly figure', () => {
    // 1.0005 g at 91.6 is 0.91646... g; the fourth decimal must not drift.
    expect(fineGoldUnits(10005, 9160)).toBe(9165);
  });
  it('refuses a figure that is not a whole number', () => {
    expect(() => fineGoldUnits(1.5, 9900)).toThrow(TOUCH_MESSAGES.wholeNumber);
    expect(() => fineGoldUnits(100, 99.5)).toThrow(TOUCH_MESSAGES.wholeNumber);
    expect(() => fineGoldUnits(Number.NaN, 9900)).toThrow();
    expect(() => fineGoldUnits(Number.MAX_SAFE_INTEGER, 9900)).toThrow();
  });
});
describe('stone amounts', () => {
  it('7.3500 g at 500 plus 2.4600 g at 700 is 5397.00', () => {
    const paise = stoneAmountPaise(73500, 50000) + stoneAmountPaise(24600, 70000);
    expect(paise).toBe(539700);
    expect(rupeesText(paise)).toBe('5397.00');
  });
  it('3.2700 g at 500, 1.3100 g at 700 and 0.2200 g at 1200 is 2816.00', () => {
    const paise = stoneAmountPaise(32700, 50000) + stoneAmountPaise(13100, 70000) + stoneAmountPaise(2200, 120000);
    expect(paise).toBe(281600);
    expect(rupeesText(paise)).toBe('2816.00');
  });
  it('rounds half-up to the paisa and a rate of 0 gives 0', () => {
    expect(stoneAmountPaise(1, 5000)).toBe(1);
    expect(stoneAmountPaise(1, 4999)).toBe(0);
    expect(stoneAmountPaise(73500, 0)).toBe(0);
  });
  it('refuses a figure that is not a whole number', () => {
    expect(() => stoneAmountPaise(7.35, 50000)).toThrow(TOUCH_MESSAGES.wholeNumber);
    expect(() => rupeesText(10.5)).toThrow(TOUCH_MESSAGES.wholeNumber);
    expect(() => touchText(9.5)).toThrow(TOUCH_MESSAGES.wholeNumber);
    expect(() => touchBpOfFineness(916.5)).toThrow(TOUCH_MESSAGES.wholeNumber);
    expect(() => chargedTouchBp(9160, 0.5)).toThrow(TOUCH_MESSAGES.wholeNumber);
  });
});
