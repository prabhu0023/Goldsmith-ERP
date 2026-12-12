import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { code128Bars } from './code128';
import type { TagLabelData } from './TagLabel';
import { TagPrintPages, tagPrintCss } from './TagPrintSheet';
import {
  bottomContentHeightMm,
  code128Modules,
  estimateTextWidthMm,
  labelHeightMm,
  labelWidthMm,
  MIN_MODULE_DOTS,
  maxBarcodeChars,
  moduleMm,
  pageHeightMm,
  panelPrintableHeightMm,
  panelPrintableWidthMm,
  TAG_CONFIG,
  topContentHeightMm,
  WORST_CASE_TEXT,
} from './tag-config';
const label = (tagNo: string): TagLabelData => ({ tagNo, grossG: '10.0000', netG: '9.0000', stones: [] });
const { topPanel, bottomPanel, fontMm, logo, barcode, weightLabels, cellGapMm, leftColumnPct } = TAG_CONFIG;
// The code the config chooses to encode, taken from a real-looking tag. If the choice changes to another
// field, give this sample that field and every fit test below follows.
const chosenCode = TAG_CONFIG.itemCodeOf(label('TAG-0526-0001'));
describe('tagPrintCss', () => {
  it('sets the page to one label with no margin and hides everything else when printing', () => {
    const css = tagPrintCss();
    for (const part of [
      '@page',
      `size: ${labelWidthMm(TAG_CONFIG)}mm ${pageHeightMm(TAG_CONFIG)}mm`,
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
  it('adds the gap to the page height', () => {
    expect(tagPrintCss({ ...TAG_CONFIG, gapMm: 3 })).toContain(`size: ${labelWidthMm(TAG_CONFIG)}mm ${labelHeightMm(TAG_CONFIG) + 3}mm`);
    expect(pageHeightMm({ ...TAG_CONFIG, gapMm: 3 })).toBe(labelHeightMm(TAG_CONFIG) + 3);
  });
  it('makes the page wide enough for the tail, whether it is printed or reserved blank', () => {
    const { tail } = TAG_CONFIG;
    const wide = labelWidthMm(TAG_CONFIG);
    expect(wide).toBe(Math.max(topPanel.widthMm, bottomPanel.widthMm) + tail.lengthMm);
    for (const printed of [true, false]) {
      expect(tagPrintCss({ ...TAG_CONFIG, tail: { ...tail, enabled: true, printed } })).toContain(`size: ${wide}mm `);
    }
    const none = { ...TAG_CONFIG, tail: { ...tail, enabled: false } };
    expect(tagPrintCss(none)).toContain(`size: ${Math.max(topPanel.widthMm, bottomPanel.widthMm)}mm `);
  });
  it('never scales or zooms', () => {
    for (const css of [tagPrintCss(), tagPrintCss({ ...TAG_CONFIG, gapMm: 3 })]) {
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
// Fit tests. They guard later edits of tag-config.ts.
describe('fit: barcode', () => {
  const printable = Math.min(panelPrintableWidthMm(topPanel), panelPrintableWidthMm(bottomPanel));
  const widthOf = (code: string) => (code128Bars(code).modules + 2 * barcode.quietModules) * moduleMm(TAG_CONFIG);
  it('keeps the bars at or above the narrowest scannable width', () => {
    expect(barcode.moduleDots).toBeGreaterThanOrEqual(MIN_MODULE_DOTS);
    expect(moduleMm(TAG_CONFIG)).toBeGreaterThanOrEqual(0.25 - 0.005);
    expect(barcode.quietModules).toBeGreaterThanOrEqual(10);
  });
  it('counts modules the way the encoder does', () => {
    for (const code of ['A831712', 'TAG-9101', 'TAG-0526-0001']) expect(code128Modules(code.length)).toBe(code128Bars(code).modules);
  });
  it('reports the longest code that fits the printable width at 203 DPI', () => {
    // 28 mm printable (31 mm panel, 1.5 mm margins), 10 quiet modules each side. Config, not test, owns the inputs.
    expect(printable).toBe(28);
    expect(maxBarcodeChars(TAG_CONFIG, printable, 2)).toBe(5); // 2 dots = 0.25 mm
    expect(maxBarcodeChars(TAG_CONFIG, printable, 1.5)).toBe(8); // 1.5 dots = 0.19 mm, below the scannable floor
    expect(maxBarcodeChars(TAG_CONFIG, 56 - 4, 2)).toBe(13); // the old 56 mm placeholder panel
  });
  // KNOWN FAILING, on purpose. The tag number TAG-MMYY-NNNN (13 characters) needs about 49.5 mm at 2 dots
  // and the 31 mm panel gives 28 mm. Do NOT shrink the bars to make it pass. The owner must pick a short
  // code (itemCodeOf in tag-config.ts) or wider media. When the chosen code fits, this test starts
  // passing, vitest reports it as failed, and the .fails below must be removed.
  it.fails(`fits the chosen code (${chosenCode}, ${chosenCode.length} characters) in each panel at the configured bar width`, () => {
    for (const panel of [topPanel, bottomPanel]) expect(widthOf(chosenCode)).toBeLessThanOrEqual(panelPrintableWidthMm(panel));
  });
  it('fits a 4 character code at the configured bar width, so the check can pass at all', () => {
    expect(widthOf('A831')).toBeLessThanOrEqual(printable);
  });
  it('would not fit the real tag numbers: this is the number to show the owner', () => {
    expect(widthOf('TAG-0526-0001')).toBeGreaterThan(printable);
    expect(maxBarcodeChars(TAG_CONFIG, printable)).toBeLessThan('TAG-0526-0001'.length);
  });
});
describe('fit: top panel', () => {
  it('fits the widest gross and net lines', () => {
    for (const line of [`${weightLabels.gross}: ${WORST_CASE_TEXT.weight}`, `${weightLabels.net}: ${WORST_CASE_TEXT.weight}`]) {
      expect(estimateTextWidthMm(line, fontMm.weights)).toBeLessThanOrEqual(panelPrintableWidthMm(topPanel));
    }
  });
  it('fits the chosen code beside the logo', () => {
    const rowMm = estimateTextWidthMm(chosenCode, fontMm.code) + logo.widthMm + cellGapMm;
    expect(rowMm).toBeLessThanOrEqual(panelPrintableWidthMm(topPanel));
  });
  it('fits every line inside the printable height', () => {
    expect(topContentHeightMm(TAG_CONFIG)).toBeLessThanOrEqual(panelPrintableHeightMm(topPanel));
  });
});
describe('fit: bottom panel', () => {
  const worst = WORST_CASE_TEXT.stone;
  it('fits the widest cell in its column', () => {
    const columnMm = { left: (panelPrintableWidthMm(bottomPanel) * leftColumnPct) / 100, right: (panelPrintableWidthMm(bottomPanel) * (100 - leftColumnPct)) / 100 };
    for (const field of TAG_CONFIG.stoneFields.filter((f) => f.column !== 'extra')) {
      const limit = columnMm[field.column as 'left' | 'right'];
      expect(estimateTextWidthMm(`${field.abbr}: ${worst}`, fontMm.stones)).toBeLessThanOrEqual(limit);
    }
  });
  it('fits each extra cell on a row of its own at worst-case weight', () => {
    const extras = TAG_CONFIG.stoneFields.filter((f) => f.column === 'extra');
    expect(extras.map((f) => f.abbr)).toEqual(['LS', 'LSB', 'SS', 'Un wt']);
    for (const f of extras) {
      expect(estimateTextWidthMm(`${f.abbr}: ${worst}`, fontMm.stones), f.abbr).toBeLessThanOrEqual(panelPrintableWidthMm(bottomPanel));
    }
  });
  it('fits every row inside the printable height', () => {
    expect(bottomContentHeightMm(TAG_CONFIG)).toBeLessThanOrEqual(panelPrintableHeightMm(bottomPanel));
  });
});
describe('label size', () => {
  it('is the top panel, the neck and the bottom panel high', () => {
    expect(labelHeightMm(TAG_CONFIG)).toBe(topPanel.heightMm + TAG_CONFIG.neckMm + bottomPanel.heightMm);
  });
  it('is the panels plus the tail wide, and the tail adds no height', () => {
    const noTail = { ...TAG_CONFIG, tail: { ...TAG_CONFIG.tail, enabled: false } };
    expect(labelWidthMm(TAG_CONFIG) - labelWidthMm(noTail)).toBe(TAG_CONFIG.tail.lengthMm);
    expect(labelHeightMm(TAG_CONFIG)).toBe(labelHeightMm(noTail));
  });
  it('keeps the tail beside the bottom panel, inside the label', () => {
    const { tail } = TAG_CONFIG;
    expect(tail.topOffsetMm).toBeGreaterThanOrEqual(0);
    expect(tail.topOffsetMm + tail.widthMm).toBeLessThanOrEqual(bottomPanel.heightMm);
  });
});
