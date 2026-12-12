import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { code128Bars } from './code128';
import type { TagLabelData } from './TagLabel';
import { TagPrintPages, tagPrintCss } from './TagPrintSheet';
import { LINE_HEIGHT, moduleMm, printableHeightMm, printableWidthMm, TAG_CONFIG } from './tag-config';

const label = (tagNo: string): TagLabelData => ({
  tagNo,
  name: `Piece ${tagNo}`,
  purity: '22K',
  huid: null,
  grossG: '10.0000',
  stoneG: '1.0000',
  netG: '9.0000',
  stoneCount: null,
  size: null,
});

describe('tagPrintCss', () => {
  it('sets the page to one label with no margin and hides everything else when printing', () => {
    const css = tagPrintCss();
    for (const part of [
      '@page',
      'size: 56mm 25mm',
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
    expect(tagPrintCss({ ...TAG_CONFIG, gapMm: 3 })).toContain('size: 56mm 28mm');
    expect(tagPrintCss({ ...TAG_CONFIG, widthMm: 40, heightMm: 30 })).toContain('size: 40mm 30mm');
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

describe('barcode width', () => {
  // Real tag numbers are TAG-MMYY-NNNN (13 characters). The check also guards later edits of tag-config.ts.
  it.each(['TAG-9101', 'TAG-0526-0001', 'TAG-1299-9999'])('fits the printable width with quiet zones for %s', (tagNo) => {
    const modules = code128Bars(tagNo).modules + 2 * TAG_CONFIG.barcode.quietModules;
    expect(modules * moduleMm(TAG_CONFIG)).toBeLessThanOrEqual(printableWidthMm(TAG_CONFIG));
  });
});

describe('weights line', () => {
  // Arial advance widths in em, which Helvetica shares. Only the characters of a weights line are listed.
  const EM: Record<string, number> = { ' ': 0.278, '.': 0.278, G: 0.778, r: 0.333, o: 0.556, s: 0.5, N: 0.722, e: 0.556, t: 0.278, S: 0.667, n: 0.556, g: 0.556 };
  const em = (s: string): number => [...s].reduce((sum, ch) => sum + (/\d/.test(ch) ? 0.556 : EM[ch]), 0);
  const worst = ['Gross 1234.5678 g', 'Net 1234.5678 g', 'Stone 1234.5678 g'];

  it('keeps the worst-case weights on one line inside the printable width', () => {
    const { fontMm, weightsGapMm } = TAG_CONFIG;
    const widthMm = worst.reduce((sum, w) => sum + em(w) * fontMm.weights, 0) + (worst.length - 1) * weightsGapMm;
    expect(widthMm).toBeLessThanOrEqual(printableWidthMm(TAG_CONFIG));
  });
  it('renders the weights without wrapping', () => {
    const html = renderToStaticMarkup(<TagPrintPages labels={[{ ...label('TAG-0526-0001'), grossG: '1234.5678', netG: '1234.5678', stoneG: '1234.5678' }]} />);
    expect(html).toContain('flex-wrap:nowrap');
    expect(html).toContain('Gross 1234.5678 g');
  });
  it('fits every line of the fullest label inside the printable height', () => {
    const { fontMm, barcode } = TAG_CONFIG;
    // name, identity, weights, stones, then the barcode and the tag number
    const textMm = (fontMm.name + fontMm.detail + fontMm.weights + fontMm.detail + fontMm.tagNo) * LINE_HEIGHT;
    expect(textMm + barcode.heightMm).toBeLessThanOrEqual(printableHeightMm(TAG_CONFIG));
  });
});
