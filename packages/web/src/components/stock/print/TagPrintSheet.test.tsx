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
  estimateTextWidthMm,
  labelHeightMm,
  labelWidthMm,
  logoBoxMm,
  MIN_MODULE_DOTS,
  maxBarcodeLength,
  moduleMm,
  pageHeightMm,
  pageWidthMm,
  panelsLeftMm,
  stoneLineBoxMm,
  stoneLineOrder,
  TAG_CONFIG,
  tailTopMm,
  topLineBoxMm,
  WORST_CASE_TEXT,
} from './tag-config';
const label = (tagNo: string): TagLabelData => ({ tagNo, grossG: '10.0000', netG: '9.0000', stones: [] });
const { topPanel, bottomPanel, fontMm, logo, barcode, weightLabels, topText, tail } = TAG_CONFIG;
/** Floating point slack for sums of millimetres. */
const EPS = 1e-6;
// Tag numbers of the current format, as the label is printed with. The longest counter is 4 digits.
const SAMPLE_TAGS = ['TAG-0526-0001', 'TAG-1226-9418', 'TAG-1299-9999'];
describe('tagPrintCss', () => {
  it('sets the page to one label with no margin and hides everything else when printing', () => {
    const css = tagPrintCss();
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
    const upright = { ...TAG_CONFIG, rotation: 0 as const, gapMm: 3 };
    expect(tagPrintCss(upright)).toContain(`size: ${labelWidthMm(TAG_CONFIG)}mm ${labelHeightMm(TAG_CONFIG) + 3}mm`);
    expect(pageHeightMm(upright)).toBe(labelHeightMm(TAG_CONFIG) + 3);
    const turned = { ...TAG_CONFIG, rotation: 90 as const, gapMm: 3 };
    expect(tagPrintCss(turned)).toContain(`size: ${labelHeightMm(TAG_CONFIG) + 3}mm ${labelWidthMm(TAG_CONFIG)}mm`);
  });
  it('prints on a horizontal page by default, 40 wide x 30 tall, with the tag turned to read vertically', () => {
    expect(TAG_CONFIG.rotation).toBe(90);
    expect(tagPrintCss()).toContain('size: 40mm 30mm');
    expect(renderToStaticMarkup(<TagPrintPages labels={[label('TAG-1001')]} />)).toContain('transform:translateX(40mm) rotate(90deg)');
    const upright = { ...TAG_CONFIG, rotation: 0 as const };
    expect(tagPrintCss(upright)).toContain('size: 30mm 40mm');
    expect(renderToStaticMarkup(<TagPrintPages labels={[label('TAG-1001')]} config={upright} />)).not.toContain('rotate(');
  });
  it('can turn the page a quarter turn: 40 wide x 30 tall, with the label rotated onto it', () => {
    const turned = { ...TAG_CONFIG, rotation: 90 as const };
    expect(tagPrintCss(turned)).toContain('size: 40mm 30mm');
    expect(renderToStaticMarkup(<TagPrintPages labels={[label('TAG-1001')]} config={turned} />)).toContain('transform:translateX(40mm) rotate(90deg)');
    const back = renderToStaticMarkup(<TagPrintPages labels={[label('TAG-1001')]} config={{ ...TAG_CONFIG, rotation: 270 }} />);
    expect(back).toContain('transform:translateY(30mm) rotate(-90deg)');
  });
  it('puts the whole tag against the right edge of wider paper, at its own size', () => {
    expect(TAG_CONFIG.paper.align).toBe('right');
    const wide = { ...TAG_CONFIG, rotation: 0 as const, paper: { widthMm: 50, align: 'right' as const } };
    expect(tagPrintCss(wide)).toContain('size: 50mm 40mm');
    const html = renderToStaticMarkup(<TagPrintPages labels={[label('TAG-1001')]} config={wide} />);
    expect(html).toContain('margin-left:20mm');
    expect(html).toContain('width:30mm;height:40mm');
    const left = renderToStaticMarkup(<TagPrintPages labels={[label('TAG-1001')]} config={{ ...wide, paper: { widthMm: 50, align: 'left' } }} />);
    expect(left).toContain('margin-left:0mm');
    // Paper narrower than the label, or not set, is the label's width: nothing is cut.
    expect(tagPrintCss({ ...TAG_CONFIG, rotation: 0, paper: { widthMm: 20, align: 'right' } })).toContain('size: 30mm 40mm');
    expect(renderToStaticMarkup(<TagPrintPages labels={[label('TAG-1001')]} />)).toContain('margin-left:0mm');
    // Turned, the tag is 40 mm across the page: on 50 mm paper it starts 10 mm in.
    const turnedWide = { ...TAG_CONFIG, rotation: 270 as const, paper: { widthMm: 50, align: 'right' as const } };
    expect(tagPrintCss(turnedWide)).toContain('size: 50mm 30mm');
    expect(renderToStaticMarkup(<TagPrintPages labels={[label('TAG-1001')]} config={turnedWide} />)).toContain('margin-left:10mm');
  });
  it('leaves no page margin, so the browser has no room for a date, time or address header', () => {
    expect(tagPrintCss()).toContain('@page { size: 40mm 30mm; margin: 0; }');
  });
  it('makes the page wide enough for the tail, whether it is printed or reserved blank', () => {
    const { tail } = TAG_CONFIG;
    const on = { ...TAG_CONFIG, tail: { ...tail, enabled: true } };
    const wide = labelWidthMm(on);
    expect(wide).toBe(Math.max(topPanel.widthMm, bottomPanel.widthMm) + tail.lengthMm);
    for (const printed of [true, false]) {
      expect(tagPrintCss({ ...on, rotation: 0, tail: { ...on.tail, printed } })).toContain(`size: ${wide}mm `);
    }
    const none = { ...TAG_CONFIG, rotation: 0 as const, tail: { ...tail, enabled: false } };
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
// Fit tests. They guard later edits of tag-config.ts. Text widths are an Arial estimate, not a browser.
describe('fit: panels and tail', () => {
  it('stacks the panels directly: about 41 mm tall in all', () => {
    expect(TAG_CONFIG.neckMm).toBe(0);
    expect(labelHeightMm(TAG_CONFIG)).toBe(topPanel.heightMm + TAG_CONFIG.neckMm + bottomPanel.heightMm);
    expect(bottomPanelTopMm(TAG_CONFIG)).toBe(topPanel.heightMm);
  });
  it('is the 30 x 40 mm label of the owner, with no width reserved for the tail', () => {
    expect([labelWidthMm(TAG_CONFIG), labelHeightMm(TAG_CONFIG)]).toEqual([30, 40]);
    expect(tagPrintCss({ ...TAG_CONFIG, rotation: 0 })).toContain('size: 30mm 40mm');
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
    expect(box.topMm + box.heightMm).toBeLessThanOrEqual(topText.topMm + EPS);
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
  const boxes = [0, 1, 2].map((i) => topLineBoxMm(TAG_CONFIG, i));
  it('turns every line to read vertically, the measured 3.6 mm apart', () => {
    expect(['down', 'up']).toContain(TAG_CONFIG.textDirection);
    expect(topText.pitchMm).toBe(3.6);
    expect(boxes[1].leftMm - boxes[0].leftMm).toBeCloseTo(3.6, 6);
  });
  it('keeps the three lines under the barcode and inside the panel', () => {
    for (const b of boxes) {
      expect(b.topMm).toBeGreaterThanOrEqual(barcode.topMm + barcode.heightMm);
      expect(b.topMm + b.heightMm).toBeLessThanOrEqual(topPanel.heightMm + EPS);
      expect(b.leftMm).toBeGreaterThanOrEqual(0);
      expect(b.leftMm + b.widthMm).toBeLessThanOrEqual(topPanel.widthMm);
    }
  });
  it('fits the widest gross and net lines along their strip', () => {
    for (const line of [`${weightLabels.gross}: ${WORST_CASE_TEXT.weight}`, `${weightLabels.net}: ${WORST_CASE_TEXT.weight}`]) {
      expect(estimateTextWidthMm(line, fontMm.weights), line).toBeLessThanOrEqual(topText.lengthMm);
    }
  });
  it('fits the item code along its strip for every current-format tag', () => {
    for (const tag of SAMPLE_TAGS) {
      expect(estimateTextWidthMm(TAG_CONFIG.itemCodeOf({ tagNo: tag }), fontMm.code), tag).toBeLessThanOrEqual(topText.lengthMm);
    }
  });
  it('keeps each line strip as wide as its type, so neighbouring lines do not touch', () => {
    expect(topText.pitchMm).toBeGreaterThanOrEqual(Math.max(fontMm.weights, fontMm.code));
  });
  it('keeps the logo inside the panel, clear of the lines, at its size', () => {
    const box = logoBoxMm(TAG_CONFIG);
    expect(box.leftMm).toBeGreaterThanOrEqual(boxes[2].leftMm + boxes[2].widthMm);
    expect(box.leftMm + box.widthMm).toBeLessThanOrEqual(topPanel.widthMm + EPS);
    expect(box.topMm).toBeGreaterThanOrEqual(barcode.topMm + barcode.heightMm);
    expect(box.topMm + box.heightMm).toBeLessThanOrEqual(topPanel.heightMm + EPS);
    expect([logo.widthMm, logo.heightMm]).toEqual([4.5, 6]);
  });
});
describe('fit: bottom panel', () => {
  const worst = WORST_CASE_TEXT.stone;
  const order = stoneLineOrder(TAG_CONFIG);
  it('prints SW KW PW BW EW, then RW WS/AD CW, then the extras, left to right', () => {
    expect(order.map((f) => f.abbr)).toEqual(['SW', 'KW', 'PW', 'BW', 'EW', 'RW', 'WS/AD', 'CW', 'LS', 'LSB', 'SS', 'Un wt']);
  });
  it('gives every field, extras included, its own strip inside the panel', () => {
    order.forEach((f, i) => {
      const b = stoneLineBoxMm(TAG_CONFIG, i);
      expect(b.leftMm, f.abbr).toBeGreaterThanOrEqual(0);
      expect(b.leftMm + b.widthMm, f.abbr).toBeLessThanOrEqual(bottomPanel.widthMm + EPS);
      expect(b.topMm, f.abbr).toBeGreaterThanOrEqual(0);
      expect(b.topMm + b.heightMm, f.abbr).toBeLessThanOrEqual(bottomPanel.heightMm + EPS);
    });
    expect(TAG_CONFIG.stones.pitchMm).toBeGreaterThanOrEqual(fontMm.stones);
  });
  it('fits every cell along its strip at worst-case weight 999.999', () => {
    for (const f of order) expect(estimateTextWidthMm(`${f.abbr}: ${worst}`, fontMm.stones), f.abbr).toBeLessThanOrEqual(TAG_CONFIG.stones.lengthMm);
  });
});
