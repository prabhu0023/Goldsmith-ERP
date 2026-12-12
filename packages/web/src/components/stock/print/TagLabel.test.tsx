import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { findCurrency } from '../../../test-support/currency';
import type { PieceFacts } from '../stock-queries';
import { code128Bars, code128CBars } from './code128';
import {
  bottomPanelTopMm,
  labelHeightMm,
  labelWidthMm,
  panelsLeftMm,
  panelsWidthMm,
  stoneLineBoxMm,
  stoneLineOrder,
  TAG_CONFIG,
  type TagConfig,
  tailTopMm,
  topLineBoxMm,
} from './tag-config';
import { TagLabel, type TagLabelData, toTagLabel } from './TagLabel';
const data = (over: Partial<TagLabelData> = {}): TagLabelData => ({
  tagNo: 'TAG-9101',
  grossG: '48.6500',
  netG: '41.5900',
  stones: [{ type: 'Stones', weightG: '7.0600' }],
  ...over,
});
const render = (d: TagLabelData, config?: TagConfig) => renderToStaticMarkup(<TagLabel data={d} config={config} />);
const facts = (over: Record<string, unknown> = {}) =>
  ({
    tagNo: 'TAG-8841',
    name: 'Antique Kundan Choker',
    kind: 'Choker',
    collection: 'Festive Bridal 2026',
    style: 'Kundan',
    purity: '22K',
    huid: '9X82K1',
    grossG: '48.6500',
    stoneG: '7.0600',
    pureGoldG: '41.5900',
    stoneCount: 5,
    stones: [{ typeId: 'INC-001', type: 'Stones', label: 'Stones', weightG: '7.0600' }],
    waxG: null,
    size: '16 in adjustable dori',
    status: 'in_stock',
    version: 3,
    ...over,
  }) as unknown as PieceFacts;
describe('TagLabel', () => {
  it('shows the tag number as text and as the barcode label', () => {
    const html = render(data());
    expect(html).toContain('>TAG-9101<');
    expect(html).toContain('aria-label="Barcode TAG-9101"');
  });
  it('draws crisp bars, one rect per bar', () => {
    const html = render(data());
    expect(html).toContain('shape-rendering="crispEdges"');
    expect(html.match(/<rect /g)).toHaveLength(code128Bars('TAG-9101').bars.length);
  });
  it('encodes the digits of a TAG-MMYY-NNNN tag in Code 128 C and prints the full tag as text', () => {
    const html = render(data({ tagNo: 'TAG-0526-0001' }));
    expect(html).toContain('aria-label="Barcode 05260001"');
    expect(html).toContain('>TAG-0526-0001<');
    expect(html).not.toContain('Barcode TAG-0526-0001');
    expect(html.match(/<rect /g)).toHaveLength(code128CBars('05260001').bars.length);
  });
  it('encodes the full tag in Code 128 B when it has no digits-only form, and still prints', () => {
    const html = render(data({ tagNo: 'TAG-9404' }));
    expect(html).toContain('aria-label="Barcode TAG-9404"');
    expect(html).toContain('>TAG-9404<');
  });
  it('cuts the barcode off at its box rather than drawing past it', () => {
    const { leftMm, topMm, widthMm, heightMm } = TAG_CONFIG.barcode;
    expect(render(data())).toContain(`class="tag-barcode" style="position:absolute;left:${leftMm}mm;top:${topMm}mm;width:${widthMm}mm;height:${heightMm}mm;overflow:hidden"`);
  });
  const boxCss = (b: { leftMm: number; topMm: number; widthMm: number; heightMm: number }) =>
    `position:absolute;left:${Number(b.leftMm.toFixed(4))}mm;top:${Number(b.topMm.toFixed(4))}mm;width:${Number(b.widthMm.toFixed(4))}mm;height:${Number(b.heightMm.toFixed(4))}mm`;
  it('prints the three top lines vertically, side by side at the pitch, under the barcode', () => {
    const html = render(data({ tagNo: 'TAG-0526-0001' }));
    for (const [i, text] of [[0, 'GW: 48.650'], [1, 'NW: 41.590'], [2, 'TAG-0526-0001']] as const) {
      expect(html).toContain(`${boxCss(topLineBoxMm(TAG_CONFIG, i))};white-space:nowrap;writing-mode:vertical-rl`);
      expect(html).toContain(`>${text}<`);
    }
  });
  it('reads top to bottom by default, and bottom to top when the config says up', () => {
    expect(TAG_CONFIG.textDirection).toBe('down');
    expect(render(data())).not.toContain('rotate(180deg)');
    const up = render(data(), { ...TAG_CONFIG, textDirection: 'up' });
    expect(up.match(/writing-mode:vertical-rl;transform:rotate\(180deg\)/g)?.length).toBe(3 + 8);
  });
  it('does not turn the barcode', () => {
    const html = render(data());
    const at = html.indexOf('class="tag-barcode"');
    expect(html.slice(at, html.indexOf('>', at))).not.toContain('writing-mode');
    expect(html.slice(at, html.indexOf('>', at))).not.toContain('rotate');
  });
  it('shows gross and net weight with three decimals', () => {
    const html = render(data());
    const { gross, net } = TAG_CONFIG.weightLabels;
    expect(html).toContain(`>${gross}: 48.650<`);
    expect(html).toContain(`>${net}: 41.590<`);
  });
  it('prints the weight abbreviations the config gives', () => {
    const html = render(data(), { ...TAG_CONFIG, weightLabels: { gross: 'G.Wt', net: 'N.Wt' } });
    expect(html).toContain('>G.Wt: 48.650<');
    expect(html).toContain('>N.Wt: 41.590<');
  });
  it('prints each stone cell as its own vertical line, at its place in the order', () => {
    const html = render(data());
    stoneLineOrder(TAG_CONFIG).slice(0, 8).forEach((field, i) => {
      expect(html).toContain(`${boxCss(stoneLineBoxMm(TAG_CONFIG, i))};white-space:nowrap;writing-mode:vertical-rl`);
      expect(html).toContain(`>${field.abbr}: `);
    });
  });
  it('puts SW KW PW BW EW down the left and RW WS/AD CW down the right, in rows', () => {
    const html = render(data({ stones: [] }));
    const order = ['SW', 'KW', 'PW', 'BW', 'EW'].map((abbr) => html.indexOf(`>${abbr}: .000<`));
    expect(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1]))).toBe(true);
    expect(html.indexOf('>RW: .000<')).toBeGreaterThan(order[4]);
    expect(html.indexOf('>WS/AD: .000<')).toBeLessThan(html.indexOf('>CW: .000<'));
  });
  it('shows the eight fixed stone cells, zero as .000', () => {
    const html = render(data({ stones: [] }));
    for (const abbr of ['SW', 'KW', 'PW', 'BW', 'EW', 'RW', 'WS/AD', 'CW']) expect(html).toContain(`>${abbr}: .000<`);
    expect(render(data())).toContain('>SW: 7.060<');
  });
  it('shows the extra cells only when they are not zero', () => {
    const plain = render(data());
    for (const abbr of ['LS:', 'LSB:', 'SS:', 'Un wt:']) expect(plain).not.toContain(abbr);
    const html = render(
      data({
        stones: [
          { type: 'Lab stones', weightG: '1.2000' },
          { type: 'Lab beads', weightG: '0.0000' },
          { type: 'Special green / red', weightG: '0.5000' },
        ],
      }),
    );
    expect(html).toContain('>LS: 1.200<');
    expect(html).toContain('>SS: 0.500<');
    expect(html).not.toContain('LSB:');
  });
  it('prints all four extra cells at their own places when every one is not zero', () => {
    const html = render(
      data({
        stones: [
          { type: 'Lab stones', weightG: '999.9990' },
          { type: 'Lab beads', weightG: '999.9990' },
          { type: 'Special green / red', weightG: '999.9990' },
          { type: 'Uncut', weightG: '999.9990' },
        ],
      }),
    );
    for (const abbr of ['LS', 'LSB', 'SS', 'Un wt']) expect(html).toContain(`>${abbr}: 999.999<`);
    const order = stoneLineOrder(TAG_CONFIG).map((f) => f.abbr);
    for (const abbr of ['LS', 'LSB', 'SS', 'Un wt']) expect(html).toContain(boxCss(stoneLineBoxMm(TAG_CONFIG, order.indexOf(abbr))));
  });
  it('prints KW from the Kundan weight line, and Un wt from the uncut line only when it is not zero', () => {
    const html = render(
      data({
        stones: [
          { type: 'Kundan weight', weightG: '2.5000' },
          { type: 'Uncut', weightG: '0.7500' },
        ],
      }),
    );
    expect(html).toContain('>KW: 2.500<');
    expect(html).toContain('>Un wt: 0.750<');
    expect(render(data({ stones: [{ type: 'Uncut', weightG: '0.0000' }] }))).not.toContain('Un wt:');
    // Uncut is no longer KW.
    expect(render(data({ stones: [{ type: 'Uncut', weightG: '0.7500' }] }))).toContain('>KW: .000<');
  });
  it('never prints a stone type that is not in the config', () => {
    const html = render(data({ stones: [{ type: 'Kemp', weightG: '3.3330' }] }));
    expect(html).not.toContain('Kemp');
    expect(html).not.toContain('3.333');
  });
  it('does not print name, purity or HUID', () => {
    const html = render(data());
    for (const part of ['Antique', 'HUID', '22K', '9X82K1']) expect(html).not.toContain(part);
  });
  it('starts the bottom panel under the top panel and the neck', () => {
    const { topPanel, bottomPanel } = TAG_CONFIG;
    expect(render(data())).toContain(`class="tag-bottom" style="position:absolute;left:${panelsLeftMm(TAG_CONFIG)}mm;top:${topPanel.heightMm}mm;width:${bottomPanel.widthMm}mm;height:${bottomPanel.heightMm}mm;overflow:hidden"`);
    const neck = { ...TAG_CONFIG, neckMm: 4 };
    expect(bottomPanelTopMm(neck)).toBe(topPanel.heightMm + 4);
    expect(render(data(), neck)).toContain(`top:${topPanel.heightMm + 4}mm;width:${bottomPanel.widthMm}mm`);
  });
  it('is 30 mm wide and 40 mm tall, with no space reserved for the tail', () => {
    expect(TAG_CONFIG.tail.enabled).toBe(false);
    expect([labelWidthMm(TAG_CONFIG), labelHeightMm(TAG_CONFIG)]).toEqual([30, 40]);
    const html = render(data());
    expect(html).toContain('width:30mm;height:40mm');
    expect(html).not.toContain('tag-tail');
  });
  it('reserves the tail beside the bottom panel and starts the panels after it, when it is on', () => {
    const on = { ...TAG_CONFIG, tail: { ...TAG_CONFIG.tail, enabled: true } };
    const { tail } = on;
    const html = render(data(), on);
    expect(html).toContain(`class="tag-tail" style="position:absolute;left:0mm;top:${tailTopMm(on)}mm;width:${tail.lengthMm}mm;height:${tail.widthMm}mm`);
    expect(html).toContain(`class="tag-top" style="position:absolute;left:${tail.lengthMm}mm;top:0mm;width:${on.topPanel.widthMm}mm;height:${on.topPanel.heightMm}mm`);
    expect(panelsLeftMm(on)).toBe(tail.lengthMm);
  });
  it('draws the tail outline only when it is printed', () => {
    const tail = { ...TAG_CONFIG.tail, enabled: true };
    expect(render(data(), { ...TAG_CONFIG, tail: { ...tail, printed: false } })).toContain('border:none');
    expect(render(data(), { ...TAG_CONFIG, tail: { ...tail, printed: true } })).toContain('border:0.2mm solid #000');
  });
  it('puts the tail after the panels when it is on the right', () => {
    const right = render(data(), { ...TAG_CONFIG, tail: { ...TAG_CONFIG.tail, enabled: true, side: 'right' } });
    expect(right).toContain(`class="tag-tail" style="position:absolute;left:${panelsWidthMm(TAG_CONFIG)}mm`);
    expect(right).toContain('class="tag-top" style="position:absolute;left:0mm');
  });
  it('prints no logo text when there is no image (the stock carries the logo), and the image when there is a path', () => {
    expect(render(data())).not.toContain('JD');
    expect(render(data())).not.toContain('tag-logo');
    const html = render(data(), { ...TAG_CONFIG, logo: { ...TAG_CONFIG.logo, imagePath: '/logo.png' } });
    expect(html).toContain('<img');
    expect(html).toContain('src="/logo.png"');
    expect(html).toContain('alt="JD"');
  });
  it('prints the item code and encodes the barcode value the config chooses', () => {
    const html = render(data(), { ...TAG_CONFIG, itemCodeOf: () => 'A447444', barcodeOf: () => ({ value: '447444', subset: 'C' }) });
    expect(html).toContain('aria-label="Barcode 447444"');
    expect(html).toContain('>A447444<');
    expect(html).not.toContain('TAG-9101');
  });
  it('shows no price and no currency', () => {
    const html = render(data());
    expect(findCurrency(html)).toBeNull();
    // The label has no 'price' or 'value' word.
    for (const word of ['\u20B9', 'Rs', 'INR', 'price', 'value']) expect(html).not.toContain(word);
  });
  it('is the size of the config in millimetres', () => {
    const html = render(data());
    expect(html).toContain(`width:${labelWidthMm(TAG_CONFIG)}mm`);
    expect(html).toContain(`height:${labelHeightMm(TAG_CONFIG)}mm`);
    const small = render(data(), {
      ...TAG_CONFIG,
      topPanel: { ...TAG_CONFIG.topPanel, widthMm: 40, heightMm: 12 },
      bottomPanel: { ...TAG_CONFIG.bottomPanel, widthMm: 40, heightMm: 14 },
      neckMm: 4,
      tail: { ...TAG_CONFIG.tail, enabled: false },
    });
    expect(small).toContain('width:40mm;height:30mm');
  });
});
describe('toTagLabel', () => {
  it('maps a piece, takes net from pureGoldG and keeps the stone rows', () => {
    expect(toTagLabel(facts())).toEqual({
      tagNo: 'TAG-8841',
      grossG: '48.6500',
      netG: '41.5900',
      stones: [{ type: 'Stones', weightG: '7.0600' }],
    });
  });
});
