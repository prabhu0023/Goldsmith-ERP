import { describe, expect, it } from 'vitest';
import {
  caratsToThousandths,
  categoryCode,
  checkHuidFormat,
  contract,
  designCode,
  formatInclusion,
  formatTagNumber,
  huidUsedMessage,
  normaliseTagNumber,
  scannedTagNumber,
  tagDigitsOnly,
  purityCode,
  purityOptionLabel,
  REFERENCE_MESSAGES,
  shopDateTime,
  thousandthsToCarats,
  styleCode,
  tagNumberNumber,
  tagUsedMessage,
} from '../src/index.js';
describe('tag number format TAG-MMYY-NNNN (EP-15-S6, Q2)', () => {
  const nov28 = shopDateTime('2026-11-28', 11, 0);
  it('formats the counter with the shop month and year', () => {
    expect(formatTagNumber(9405, nov28)).toBe('TAG-1126-9405');
    expect(formatTagNumber(9406, shopDateTime('2026-12-02', 10, 0))).toBe('TAG-1226-9406');
  });
  it('takes the month from Asia/Kolkata: 31 Dec 23:00 UTC is January', () => {
    expect(formatTagNumber(12, Date.UTC(2026, 11, 31, 23, 0))).toBe('TAG-0127-0012');
  });
  it('pads to four digits and grows past 9999 instead of failing', () => {
    expect(formatTagNumber(7, nov28)).toBe('TAG-1126-0007');
    expect(formatTagNumber(10000, nov28)).toBe('TAG-1126-10000');
  });
  it('normalises a typed tag and reads the counter number of either form', () => {
    expect(normaliseTagNumber(' tag-8841 ')).toBe('TAG-8841');
    expect(tagNumberNumber('TAG-9404')).toBe(9404);
    expect(tagNumberNumber('TAG-1126-9405')).toBe(9405);
    expect(tagNumberNumber('TAG-2026-8841')).toBe(8841);
    expect(tagNumberNumber('Ring 4')).toBeNull();
    expect(tagUsedMessage('TAG-8841')).toBe('TAG-8841 is already used on another piece.');
  });
});
describe('tag number from the barcode: digits only or full', () => {
  it('turns the digits-only form back into the stored tag, and leaves the full form as typed', () => {
    expect(scannedTagNumber('05260001')).toBe('TAG-0526-0001');
    expect(scannedTagNumber(' 12269418\n')).toBe('TAG-1226-9418');
    expect(scannedTagNumber('112610000')).toBe('TAG-1126-10000');
    expect(scannedTagNumber('tag-0526-0001')).toBe('TAG-0526-0001');
  });
  it('leaves any value that is not 8 to 13 digits alone', () => {
    for (const raw of ['0526000', '9404', 'TAG-9404', 'Ring 4', '0526 0001']) expect(scannedTagNumber(raw), raw).toBe(raw.trim().toUpperCase());
  });
  it('gives the digits-only form of a TAG-MMYY-NNNN tag and none for any other tag', () => {
    expect(tagDigitsOnly('TAG-0526-0001')).toBe('05260001');
    expect(tagDigitsOnly('tag-1126-10000')).toBe('112610000');
    expect(tagDigitsOnly('TAG-9404')).toBeNull();
    expect(tagDigitsOnly('TAG-052-0001')).toBeNull();
    expect(tagDigitsOnly('Ring 4')).toBeNull();
  });
  it('round-trips: the digits of a tag scan back to that tag', () => {
    for (const tag of ['TAG-0526-0001', 'TAG-1226-9418', 'TAG-0127-0012', 'TAG-1126-10000']) {
      expect(scannedTagNumber(tagDigitsOnly(tag) as string)).toBe(tag);
    }
  });
});
describe('HUID rule (EP-15-S8)', () => {
  it('trims and upper-cases an accepted HUID (AC2)', () => {
    expect(checkHuidFormat('4t71m9 ')).toEqual({ ok: true, huid: '4T71M9' });
  });
  it('refuses the wrong length or characters with the rule (AC1, AC3)', () => {
    for (const raw of ['9X82K', '4T71-M9', '4T71M9X']) {
      expect(checkHuidFormat(raw), raw).toEqual({ ok: false, message: 'A HUID is 6 letters and digits, like 9X82K1.' });
    }
  });
  it('lets an empty HUID through as none', () => {
    expect(checkHuidFormat('')).toEqual({ ok: true, huid: null });
    expect(checkHuidFormat('  ')).toEqual({ ok: true, huid: null });
    expect(huidUsedMessage('9X82K1', 'TAG-2026-8841')).toBe('9X82K1 is already on TAG-2026-8841.');
  });
});
describe('reference lists (EP-15-S1, S4, S5)', () => {
  it('labels a purity as the picker shows it', () => {
    expect(purityOptionLabel('22K', 916)).toBe('22K (916)');
  });
  it('says which list a refused value is not on', () => {
    expect(REFERENCE_MESSAGES.unknown('purity')).toBe('Pick a purity from the list.');
    expect(REFERENCE_MESSAGES.retired('Antique', 'style')).toBe('Antique is no longer on the style list.');
  });
  it('carries ids, not words: "Temple Haram" is refused in place of a category id (S4 AC5)', () => {
    expect(categoryCode.safeParse('Temple Haram').success).toBe(false);
    expect(categoryCode.safeParse(' CAT-001 ').data).toBe('CAT-001');
    expect(styleCode.safeParse('Antique').success).toBe(false);
    expect(purityCode.safeParse('22K').success).toBe(false);
    expect(designCode.safeParse('DS-004').success).toBe(true);
    expect(contract.createDesign.input.safeParse({ name: 'Haram', categoryId: 'Temple Haram', styleId: 'STY-001' }).success).toBe(false);
  });
  it('gives a design no weight field (BR-15-1)', () => {
    expect(Object.keys(contract.readDesign.result.shape.design.shape).filter((k) => /G$|weight/i.test(k))).toEqual([]);
  });
});
describe('inclusion figures (EP-15-S9)', () => {
  it('carats are exact thousandths with up to three decimals, never rounded', () => {
    expect(caratsToThousandths('3.100')).toEqual({ ok: true, units: 3100 });
    expect(caratsToThousandths('2.4')).toEqual({ ok: true, units: 2400 });
    expect(caratsToThousandths('0')).toEqual({ ok: true, units: 0 });
    for (const bad of ['3.1000', '-1', '1,5', '.5', '1.', 'abc', '']) expect(caratsToThousandths(bad).ok, bad).toBe(false);
    expect(thousandthsToCarats(3100)).toBe('3.100');
    expect(thousandthsToCarats(5)).toBe('0.005');
  });
  it('a row reads "Emerald 3.100 cts · 0.6200 g" in carats and "Lac and foil 1.1500 g" in grams', () => {
    expect(formatInclusion({ label: 'Emerald', weightUnits: 6200, caratUnits: 3100 })).toBe('Emerald 3.100 cts · 0.6200 g');
    expect(formatInclusion({ label: 'Lac and foil', weightUnits: 11500, caratUnits: null })).toBe('Lac and foil 1.1500 g');
  });
});
