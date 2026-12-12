import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { code128Bars, code128CBars } from './code128';
import type { TagLabelData } from './TagLabel';
import { TagPrintPages, tagPrintCss } from './TagPrintSheet';
import {
  barcodeWidthMm,
  bottomPanelTopMm,
  code128CModules,
  code128Modules,
  columnWidthMm,
  estimateTextWidthMm,
  extraSlots,
  labelHeightMm,
  labelWidthMm,
  logoBoxMm,
  MIN_MODULE_DOTS,
  maxBarcodeLength,
  moduleMm,
  pageHeightMm,
  pageWidthMm,
  panelsLeftMm,
  stoneCellBoxMm,
  stoneContentBottomMm,
  TAG_CONFIG,
  tailTopMm,
  topRowTopMm,
  WORST_CASE_TEXT,
} from './tag-config';
const label = (tagNo: string): TagLabelData => ({ tagNo, grossG: '10.0000', netG: '9.0000', stones: [] });
const { topPanel, bottomPanel, fontMm, logo, barcode, weightLabels, topText, tail } = TAG_CONFIG;
/** Floating point slack for sums of millimetres. */
const EPS = 1e-6;
/** The config with the page set to the tag's own size, for the page-size tests. */
const SIZED = { ...TAG_CONFIG, paper: { widthMm: null, align: 'right' as const, edgeMm: 0 } };
// Tag numbers of the current format, as the label is printed with. The longest counter is 4 digits.
const SAMPLE_TAGS = ['TAG-0526-0001', 'TAG-1226-9418', 'TAG-1299-9999'];
describe('tagPrintCss', () => {
  it('sets the page to one label with no margin and hides everything else when printing', () => {
    const css = tagPrintCss(SIZED);
    for (const part of [
      '@page',
      `size: ${pageWidthMm(TAG_CONFIG)}mm ${pageHeightMm(TAG_CONFIG)}mm`,
      'margin: 0',
      '@media print',
      'overflow: hidden',
      'break-after: page',
      'body > *:not(.tag-print-root)',
    ]) {
      expect(css).toContain(part);
    }
    expect(css.indexOf('.tag-print-root { display: none; }')).toBeLessThan(css.indexOf('@media print'));
  });
  it('adds the gap along the label height: page height upright, page width when turned', () => {
    const upright = { ...SIZED, rotation: 0 as const, gapMm: 3 };
    expect(tagPrintCss(upright)).toContain(`size: ${labelWidthMm(TAG_CONFIG)}mm ${labelHeightMm(TAG_CONFIG) + 3}mm`);
    expect(pageHeightMm(upright)).toBe(labelHeightMm(TAG_CONFIG) + 3);
    const turned = { ...SIZED, rotation: 90 as const, gapMm: 3 };
    expect(tagPrintCss(turned)).toContain(`size: ${labelHeightMm(TAG_CONFIG) + 3}mm ${labelWidthMm(TAG_CONFIG)}mm`);
  });
  it("prints upright by default, 30 wide x 40 tall like the owner's tag, with nothing turned", () => {
    expect(TAG_CONFIG.rotation).toBe(0);
    expect(tagPrintCss(SIZED)).toContain('size: 30mm 40mm');
    expect(renderToStaticMarkup(<TagPrintPages labels={[label('TAG-1001')]} />)).not.toContain('rotate(');
  });
  it('can turn the page a quarter turn: 40 wide x 30 tall, with the label rotated onto it', () => {
    const turned = { ...SIZED, rotation: 90 as const };
    expect(tagPrintCss(turned)).toContain('size: 40mm 30mm');
    expect(renderToStaticMarkup(<TagPrintPages labels={[label('TAG-1001')]} config={turned} />)).toContain('transform:translateX(40mm) rotate(90deg)');
    const back = renderToStaticMarkup(<TagPrintPages labels={[label('TAG-1001')]} config={{ ...TAG_CONFIG, rotation: 270 }} />);
    expect(back).toContain('transform:translateY(30mm) rotate(-90deg)');
  });
  it('puts the whole tag against the right edge of wider paper, at its own size', () => {
    expect(TAG_CONFIG.paper.align).toBe('right');
    const wide = { ...SIZED, rotation: 0 as const, paper: { widthMm: 50, align: 'right' as const, edgeMm: 0 } };
    expect(tagPrintCss(wide)).toContain('size: 50mm 40mm');
    const html = renderToStaticMarkup(<TagPrintPages labels={[label('TAG-1001')]} config={wide} />);
    expect(html).toContain('margin-left:20mm');
    expect(html).toContain('width:30mm;height:40mm');
    const left = renderToStaticMarkup(<TagPrintPages labels={[label('TAG-1001')]} config={{ ...wide, paper: { widthMm: 50, align: 'left', edgeMm: 0 } }} />);
    expect(left).toContain('margin-left:0mm');
    // Paper narrower than the label, or not set, is the label's width: nothing is cut.
    expect(tagPrintCss({ ...SIZED, rotation: 0, paper: { widthMm: 20, align: 'right', edgeMm: 0 } })).toContain('size: 30mm 40mm');
    expect(renderToStaticMarkup(<TagPrintPages labels={[label('TAG-1001')]} config={SIZED} />)).toContain('margin-left:0mm');
    // Turned, the tag is 40 mm across the page: on 50 mm paper it starts 10 mm in.
    const turnedWide = { ...SIZED, rotation: 270 as const, paper: { widthMm: 50, align: 'right' as const, edgeMm: 0 } };
    expect(tagPrintCss(turnedWide)).toContain('size: 50mm 30mm');
    expect(renderToStaticMarkup(<TagPrintPages labels={[label('TAG-1001')]} config={turnedWide} />)).toContain('margin-left:10mm');
  });
  it('prints on the driver paper by default, with the tag against its right edge: the right-hand label of a 2-up roll', () => {
    expect(TAG_CONFIG.paper).toEqual({ widthMm: 'driver', align: 'right', edgeMm: 0 });
    const css = tagPrintCss();
    expect(css).toContain('@page { margin: 0; }');
    expect(css).not.toContain('size:');
    expect(css).toContain(`.tag-print-page { width: 100%; height: ${labelHeightMm(TAG_CONFIG)}mm;`);
    const html = renderToStaticMarkup(<TagPrintPages labels={[label('TAG-1001')]} />);
    expect(html).toContain('class="tag-print-place" style="width:max-content;margin-left:auto;margin-right:0mm"');
    expect(html).toContain(`width:${labelWidthMm(TAG_CONFIG)}mm;height:${labelHeightMm(TAG_CONFIG)}mm`);
  });
  it('keeps the tag the configured distance in from the right edge, or puts it on the left label', () => {
    const inset = renderToStaticMarkup(<TagPrintPages labels={[label('TAG-1001')]} config={{ ...TAG_CONFIG, paper: { widthMm: 'driver', align: 'right', edgeMm: 1.5 } }} />);
    expect(inset).toContain('margin-left:auto;margin-right:1.5mm');
    const left = renderToStaticMarkup(<TagPrintPages labels={[label('TAG-1001')]} config={{ ...TAG_CONFIG, paper: { widthMm: 'driver', align: 'left', edgeMm: 0 } }} />);
    expect(left).toContain('style="width:max-content;margin-left:0mm"');
  });
  it('leaves no page margin, so the browser has no room for a date, time or address header', () => {
    expect(tagPrintCss(SIZED)).toContain('@page { size: 30mm 40mm; margin: 0; }');
  });
  it('makes the page wide enough for the tail, whether it is printed or reserved blank', () => {
    const { tail } = TAG_CONFIG;
    const on = { ...SIZED, tail: { ...tail, enabled: true } };
    const wide = labelWidthMm(on);
    expect(wide).toBe(Math.max(topPanel.widthMm, bottomPanel.widthMm) + tail.lengthMm);
    for (const printed of [true, false]) {
      expect(tagPrintCss({ ...on, rotation: 0, tail: { ...on.tail, printed } })).toContain(`size: ${wide}mm `);
    }
    const none = { ...SIZED, rotation: 0 as const, tail: { ...tail, enabled: false } };
    expect(tagPrintCss(none)).toContain(`size: ${Math.max(topPanel.widthMm, bottomPanel.widthMm)}mm `);
  });
  it('never scales or zooms', () => {
    for (const css of [tagPrintCss(SIZED), tagPrintCss({ ...SIZED, gapMm: 3 })]) {
      expect(css).not.toContain('scale(');
      expect(css).not.toContain('zoom');
    }
  });
});
describe('TagPrintPages', () => {
  it('renders one page and one barcode per label, in order', () => {
    const html = renderToStaticMarkup(<TagPrintPages labels={[label('TAG-1001'), label('TAG-1002'), label('TAG-1003')]} />);
    expect(html.match(/class="tag-print-page"/g)).toHaveLength(3);
    expect(html.match(/role="img"/g)).toHaveLength(3);
    expect(html.indexOf('Barcode TAG-1001')).toBeLessThan(html.indexOf('Barcode TAG-1002'));
    expect(html.indexOf('Barcode TAG-1002')).toBeLessThan(html.indexOf('Barcode TAG-1003'));
    expect(html).toContain('class="tag-print-root"');
    expect(html).toContain('aria-hidden="true"');
  });
});
// Fit tests. They guard later edits of tag-config.ts. Text widths are an Arial estimate, not a browser.
describe('fit: panels and tail', () => {
  it('stacks the panels directly: about 41 mm tall in all', () => {
    expect(TAG_CONFIG.neckMm).toBe(0);
    expect(labelHeightMm(TAG_CONFIG)).toBe(topPanel.heightMm + TAG_CONFIG.neckMm + bottomPanel.heightMm);
    expect(bottomPanelTopMm(TAG_CONFIG)).toBe(topPanel.heightMm);
  });
  it('is the 30 x 40 mm label of the owner, with no width reserved for the tail', () => {
    expect([labelWidthMm(TAG_CONFIG), labelHeightMm(TAG_CONFIG)]).toEqual([30, 40]);
    expect(tagPrintCss({ ...SIZED, rotation: 0 })).toContain('size: 30mm 40mm');
  });
  it('adds the tail length to the width, and no height, when the tail is on', () => {
    const on = { ...TAG_CONFIG, tail: { ...tail, enabled: true } };
    expect(labelWidthMm(on) - labelWidthMm(TAG_CONFIG)).toBe(tail.lengthMm);
    expect(labelHeightMm(on)).toBe(labelHeightMm(TAG_CONFIG));
  });
  it('keeps the tail beside the bottom panel, inside the label, and centred where the config says', () => {
    const on = { ...TAG_CONFIG, tail: { ...tail, enabled: true } };
    expect(tailTopMm(TAG_CONFIG)).toBeGreaterThanOrEqual(bottomPanelTopMm(TAG_CONFIG));
    expect(tailTopMm(TAG_CONFIG) + tail.widthMm).toBeLessThanOrEqual(bottomPanelTopMm(TAG_CONFIG) + bottomPanel.heightMm + EPS);
    expect(labelHeightMm(TAG_CONFIG) - (tailTopMm(TAG_CONFIG) + tail.widthMm / 2)).toBeCloseTo(tail.centreFromBottomMm, 6);
    if (tail.side === 'left') expect(panelsLeftMm(on)).toBe(tail.lengthMm);
  });
});
describe('fit: barcode', () => {
  const box = barcode;
  const cMm = (digits: string) => barcodeWidthMm(TAG_CONFIG, code128CBars(digits).modules);
  it('keeps the bars at or above the narrowest scannable width, at 203 DPI', () => {
    expect(barcode.dpi).toBe(203);
    expect(barcode.moduleDots).toBeGreaterThanOrEqual(MIN_MODULE_DOTS);
    expect(moduleMm(TAG_CONFIG)).toBeGreaterThanOrEqual(0.25 - 0.005);
    expect(barcode.quietModules).toBeGreaterThanOrEqual(10);
  });
  it('lies inside the top panel and above the text rows', () => {
    expect(box.leftMm + box.widthMm).toBeLessThanOrEqual(topPanel.widthMm);
    expect(box.topMm + box.heightMm).toBeLessThanOrEqual(topText.firstRowTopMm + EPS);
  });
  it('counts modules the way the encoders do', () => {
    for (const code of ['A831712', 'TAG-9101', 'TAG-0526-0001']) expect(code128Modules(code.length)).toBe(code128Bars(code).modules);
    for (const digits of ['05260001', '12269418', '00']) expect(code128CModules(digits.length)).toBe(code128CBars(digits).modules);
  });
  it('fits every current-format tag, as digits in Code 128 C, with the quiet zones, inside the box', () => {
    for (const tag of SAMPLE_TAGS) {
      const { value, subset } = TAG_CONFIG.barcodeOf({ tagNo: tag });
      expect(subset).toBe('C');
      expect(value).toMatch(/^\d{8}$/);
      expect(cMm(value), tag).toBeLessThanOrEqual(box.widthMm);
    }
    expect(cMm('05260001')).toBeCloseTo(24.77, 1);
  });
  it('is tall enough: at least 15 percent of the bar width', () => {
    const barsMm = code128CBars('05260001').modules * moduleMm(TAG_CONFIG);
    expect(box.heightMm).toBeGreaterThanOrEqual(0.15 * barsMm - 0.05);
  });
  it('reports the longest code that fits the box at 2 dots and 203 DPI', () => {
    // 25 mm box / 0.25 mm = 99 modules, minus 2 x 10 quiet = 79: B is 35 + 11 x chars, C is 35 + 11 x pairs.
    expect(maxBarcodeLength(TAG_CONFIG, 'B')).toBe(4);
    expect(maxBarcodeLength(TAG_CONFIG, 'C')).toBe(8);
    // The 18 mm bars-only box measured on the photo holds less once the quiet zones are inside it.
    expect(maxBarcodeLength(TAG_CONFIG, 'B', 18)).toBe(1);
    expect(maxBarcodeLength(TAG_CONFIG, 'C', 18)).toBe(2);
  });
  it('does not fit a 9 digit code (a counter past 9999) in the box, and the max length says so', () => {
    expect(cMm('112610000')).toBeGreaterThan(box.widthMm);
    expect(9).toBeGreaterThan(maxBarcodeLength(TAG_CONFIG, 'C'));
  });
  // The full TAG-MMYY-NNNN text is never encoded: in Code 128 B it is 13 characters, 178 modules, 44.5 mm
  // with the quiet zones, wider than the 30 mm panel. The barcode carries its 8 digits in Code 128 C and the
  // full text is printed on the item-code row for people. The scan side restores the tag from the digits.
  it('does not encode the long TAG-MMYY-NNNN text: it would be 44.5 mm, and the digits are used instead', () => {
    const tag = 'TAG-0526-0001';
    expect(barcodeWidthMm(TAG_CONFIG, code128Bars(tag).modules)).toBeGreaterThan(topPanel.widthMm);
    expect(barcodeWidthMm(TAG_CONFIG, code128Bars(tag).modules)).toBeGreaterThan(box.widthMm);
    expect(maxBarcodeLength(TAG_CONFIG, 'B')).toBeLessThan(tag.length);
    expect(TAG_CONFIG.barcodeOf({ tagNo: tag })).toEqual({ value: '05260001', subset: 'C' });
    expect(TAG_CONFIG.itemCodeOf({ tagNo: tag })).toBe(tag);
  });
  it('writes a tag with no digits-only form in full in Code 128 B, and says it does not fit the box', () => {
    for (const tag of ['TAG-9404', 'TAG-052-0001', 'RING 4']) {
      expect(TAG_CONFIG.barcodeOf({ tagNo: tag }), tag).toEqual({ value: tag, subset: 'B' });
      expect(barcodeWidthMm(TAG_CONFIG, code128Bars(tag).modules), tag).toBeGreaterThan(box.widthMm);
    }
  });
});
describe('fit: top panel', () => {
  const rowBottom = (row: number) => topRowTopMm(TAG_CONFIG, row) + topText.rowPitchMm;
  it("sets the type 2 px (0.53 mm) larger than the old tag's 2.6 / 2.2 mm, rows 3.6 mm apart", () => {
    const px = 25.4 / 96;
    expect(fontMm.weights).toBeCloseTo(2.6 + 2 * px, 2);
    expect(fontMm.code).toBeCloseTo(2.2 + 2 * px, 2);
    expect(topText.rowPitchMm).toBe(3.6);
    expect(topText.rowPitchMm).toBeGreaterThan(fontMm.weights * 0.716);
  });
  it('keeps the three rows under the barcode and inside the panel', () => {
    expect(topRowTopMm(TAG_CONFIG, 0)).toBeGreaterThanOrEqual(barcode.topMm + barcode.heightMm);
    expect(rowBottom(2)).toBeLessThanOrEqual(topPanel.heightMm);
  });
  it('fits the widest gross and net lines inside the panel', () => {
    for (const line of [`${weightLabels.gross}${TAG_CONFIG.separator}${WORST_CASE_TEXT.weight}`, `${weightLabels.net}${TAG_CONFIG.separator}${WORST_CASE_TEXT.weight}`]) {
      expect(topText.leftMm + estimateTextWidthMm(line, fontMm.weights), line).toBeLessThanOrEqual(topPanel.widthMm);
    }
  });
  it("halves the old tag's top margin: 1.15 mm above the barcode instead of 2.3", () => {
    expect(barcode.topMm).toBeCloseTo(2.3 / 2, 6);
    expect(topRowTopMm(TAG_CONFIG, 0) - (barcode.topMm + barcode.heightMm)).toBeCloseTo(0.5, 6);
  });
  it('fits the item code inside the panel for every current-format tag', () => {
    for (const tag of SAMPLE_TAGS) {
      const text = TAG_CONFIG.itemCodeOf({ tagNo: tag });
      expect(topText.leftMm + estimateTextWidthMm(text, fontMm.code), tag).toBeLessThanOrEqual(topPanel.widthMm);
    }
  });
});
describe('fit: bottom panel', () => {
  const worst = WORST_CASE_TEXT.stone;
  const fixed = TAG_CONFIG.stoneFields.filter((f) => f.column !== 'extra');
  const extras = TAG_CONFIG.stoneFields.filter((f) => f.column === 'extra');
  it("puts the right column at 47 percent of the panel and the rows 3.1 mm apart, as on the owner's tag", () => {
    expect(TAG_CONFIG.stones.rightColumnPct).toBe(47);
    expect(TAG_CONFIG.stones.rowPitchMm).toBe(3.1);
    expect(TAG_CONFIG.stones.leftMm).toBe(1);
    expect(stoneCellBoxMm(TAG_CONFIG, 'right', 0).leftMm).toBeCloseTo(0.47 * bottomPanel.widthMm, 6);
    expect(stoneCellBoxMm(TAG_CONFIG, 'left', 1).topMm - stoneCellBoxMm(TAG_CONFIG, 'left', 0).topMm).toBeCloseTo(3.1, 6);
  });
  it('lists SW KW PW BW EW on the left and RW WS/AD CW on the right', () => {
    expect(fixed.filter((f) => f.column === 'left').map((f) => f.abbr)).toEqual(['SW', 'KW', 'PW', 'BW', 'EW']);
    expect(fixed.filter((f) => f.column === 'right').map((f) => f.abbr)).toEqual(['RW', 'WS/AD', 'CW']);
  });
  it('prints the stone cells bold, so they do not print faint next to GW and NW', () => {
    expect(TAG_CONFIG.stonesFontWeight).toBe(700);
    expect(estimateTextWidthMm('WS/AD:999.999', 2.1, 700)).toBeGreaterThan(estimateTextWidthMm('WS/AD:999.999', 2.1, 400));
  });
  it('fits the widest cell inside its column, and so inside the panel, at 999.999', () => {
    for (const f of fixed) {
      const column = f.column as 'left' | 'right';
      const box = stoneCellBoxMm(TAG_CONFIG, column, 0);
      const width = estimateTextWidthMm(`${f.abbr}${TAG_CONFIG.separator}${worst}`, fontMm.stones, TAG_CONFIG.stonesFontWeight);
      expect(width, f.abbr).toBeLessThanOrEqual(columnWidthMm(TAG_CONFIG, column));
      expect(box.leftMm + width, f.abbr).toBeLessThanOrEqual(bottomPanel.widthMm);
    }
  });
  it('has a fixed place for every extra cell, so none is dropped when all are non-zero', () => {
    const slots = extraSlots(TAG_CONFIG);
    expect(slots.length).toBeGreaterThanOrEqual(extras.length);
    expect(new Set(slots.map((s) => `${s.column}${s.row}`)).size).toBe(slots.length);
    const taken = new Set(['left', 'right'].flatMap((column) => fixed.filter((f) => f.column === column).map((_, row) => `${column}${row}`)));
    for (const slot of slots) expect(taken.has(`${slot.column}${slot.row}`), `${slot.column} ${slot.row} is taken by a fixed cell`).toBe(false);
  });
  it('fits each extra cell inside its slot and the panel at worst-case weight', () => {
    const slots = extraSlots(TAG_CONFIG);
    extras.forEach((f, i) => {
      const slot = slots[i];
      const box = stoneCellBoxMm(TAG_CONFIG, slot.column, slot.row);
      const width = estimateTextWidthMm(`${f.abbr}${TAG_CONFIG.separator}${worst}`, fontMm.stones, TAG_CONFIG.stonesFontWeight);
      expect(width, f.abbr).toBeLessThanOrEqual(box.widthMm);
      expect(box.leftMm + width, f.abbr).toBeLessThanOrEqual(bottomPanel.widthMm);
      expect(box.topMm + box.heightMm, f.abbr).toBeLessThanOrEqual(bottomPanel.heightMm);
    });
  });
  it("halves the old tag's space between the tag number and the stones (4.65 -> 2.3 mm); EW ends 33.25 mm down", () => {
    const codeBottom = topRowTopMm(TAG_CONFIG, 2) + topText.rowPitchMm;
    const swTop = topPanel.heightMm + TAG_CONFIG.neckMm + stoneCellBoxMm(TAG_CONFIG, 'left', 0).topMm;
    expect(swTop - codeBottom).toBeCloseTo(2.3, 6);
    const ew = stoneCellBoxMm(TAG_CONFIG, 'left', 4);
    expect(topPanel.heightMm + TAG_CONFIG.neckMm + ew.topMm + ew.heightMm).toBeCloseTo(33.25, 6);
  });
  it('keeps the logo space inside the bottom panel and clear of every fixed row and the first three extras', () => {
    const box = logoBoxMm(TAG_CONFIG);
    expect(box.leftMm).toBeGreaterThanOrEqual(0);
    expect(box.leftMm + box.widthMm).toBeLessThanOrEqual(bottomPanel.widthMm + EPS);
    expect(box.topMm + box.heightMm).toBeLessThanOrEqual(bottomPanel.heightMm + EPS);
    expect([logo.widthMm, logo.heightMm]).toEqual([4.5, 6]);
    const overlaps = (b: { leftMm: number; topMm: number; widthMm: number; heightMm: number }) =>
      b.leftMm < box.leftMm + box.widthMm && box.leftMm < b.leftMm + b.widthMm && b.topMm < box.topMm + box.heightMm && box.topMm < b.topMm + b.heightMm;
    for (const column of ['left', 'right'] as const) {
      TAG_CONFIG.stoneFields.filter((f) => f.column === column).forEach((f, row) => {
        expect(overlaps(stoneCellBoxMm(TAG_CONFIG, column, row)), f.abbr).toBe(false);
      });
    }
    const slots = extraSlots(TAG_CONFIG);
    for (const slot of slots.slice(0, 3)) expect(overlaps(stoneCellBoxMm(TAG_CONFIG, slot.column, slot.row))).toBe(false);
    // Known: the fourth extra (Un wt) sits where the logo is. It prints only when the uncut weight is not zero.
    expect(overlaps(stoneCellBoxMm(TAG_CONFIG, slots[3].column, slots[3].row))).toBe(true);
  });
  it('keeps every row, with the extras row, inside the panel height', () => {
    expect(stoneContentBottomMm(TAG_CONFIG)).toBeLessThanOrEqual(bottomPanel.heightMm);
    expect(extras.map((f) => f.abbr)).toEqual(['LS', 'LSB', 'SS', 'Un wt']);
  });
});
