import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { code128Bars } from './code128';
import type { TagLabelData } from './TagLabel';
import { TagPrintPages, tagPrintCss } from './TagPrintSheet';
import {
  bottomContentHeightMm,
  estimateTextWidthMm,
  labelHeightMm,
  moduleMm,
  pageHeightMm,
  panelPrintableHeightMm,
  panelPrintableWidthMm,
  TAG_CONFIG,
  topContentHeightMm,
} from './tag-config';
const label = (tagNo: string): TagLabelData => ({ tagNo, grossG: '10.0000', netG: '9.0000', stones: [] });
const { topPanel, bottomPanel, fontMm, logo, barcode, weightLabels, cellGapMm, leftColumnPct } = TAG_CONFIG;
describe('tagPrintCss', () => {
  it('sets the page to one label with no margin and hides everything else when printing', () => {
    const css = tagPrintCss();
    for (const part of [
      '@page',
      `size: 56mm ${pageHeightMm(TAG_CONFIG)}mm`,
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
    expect(tagPrintCss({ ...TAG_CONFIG, gapMm: 3 })).toContain(`size: 56mm ${labelHeightMm(TAG_CONFIG) + 3}mm`);
    expect(pageHeightMm({ ...TAG_CONFIG, gapMm: 3 })).toBe(labelHeightMm(TAG_CONFIG) + 3);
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
// Fit tests. Real tag numbers are TAG-MMYY-NNNN (13 characters). They also guard later edits of tag-config.ts.
describe('fit: barcode', () => {
  it.each(['TAG-9101', 'TAG-0526-0001', 'TAG-1299-9999'])('fits each panel printable width with quiet zones for %s', (tagNo) => {
    const widthMm = (code128Bars(tagNo).modules + 2 * barcode.quietModules) * moduleMm(TAG_CONFIG);
    expect(widthMm).toBeLessThanOrEqual(panelPrintableWidthMm(topPanel));
    expect(widthMm).toBeLessThanOrEqual(panelPrintableWidthMm(bottomPanel));
  });
});
describe('fit: top panel', () => {
  it('fits the widest gross and net lines', () => {
    for (const line of [`${weightLabels.gross}: 100000.000`, `${weightLabels.net}: 100000.000`]) {
      expect(estimateTextWidthMm(line, fontMm.weights)).toBeLessThanOrEqual(panelPrintableWidthMm(topPanel));
    }
  });
  it('fits a 13-character code beside the logo', () => {
    const rowMm = estimateTextWidthMm('TAG-1299-9999', fontMm.code) + logo.widthMm + cellGapMm;
    expect(rowMm).toBeLessThanOrEqual(panelPrintableWidthMm(topPanel));
  });
  it('fits every line inside the printable height', () => {
    expect(topContentHeightMm(TAG_CONFIG)).toBeLessThanOrEqual(panelPrintableHeightMm(topPanel));
  });
});
describe('fit: bottom panel', () => {
  const worst = '100000.000';
  it('fits the widest cell in its column', () => {
    const columnMm = { left: (panelPrintableWidthMm(bottomPanel) * leftColumnPct) / 100, right: (panelPrintableWidthMm(bottomPanel) * (100 - leftColumnPct)) / 100 };
    for (const field of TAG_CONFIG.stoneFields.filter((f) => f.column !== 'extra')) {
      const limit = columnMm[field.column as 'left' | 'right'];
      expect(estimateTextWidthMm(`${field.abbr}: ${worst}`, fontMm.stones)).toBeLessThanOrEqual(limit);
    }
  });
  it('fits the extra row with all three extras at worst-case weight', () => {
    const extras = TAG_CONFIG.stoneFields.filter((f) => f.column === 'extra');
    expect(extras).toHaveLength(3);
    // cellGapMm is kept between neighbouring cells.
    const rowMm = extras.reduce((sum, f) => sum + estimateTextWidthMm(`${f.abbr}: ${worst}`, fontMm.stones), 0) + (extras.length - 1) * cellGapMm;
    expect(rowMm).toBeLessThanOrEqual(panelPrintableWidthMm(bottomPanel));
  });
  it('fits every row inside the printable height', () => {
    expect(bottomContentHeightMm(TAG_CONFIG)).toBeLessThanOrEqual(panelPrintableHeightMm(bottomPanel));
  });
});
describe('label height', () => {
  it('is the top panel, the neck and the bottom panel', () => {
    expect(labelHeightMm(TAG_CONFIG)).toBe(topPanel.heightMm + TAG_CONFIG.neckMm + bottomPanel.heightMm);
  });
});
