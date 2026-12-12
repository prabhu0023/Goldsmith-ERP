import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { findCurrency } from '../../../test-support/currency';
import type { PieceFacts } from '../stock-queries';
import { code128Bars } from './code128';
import { labelHeightMm, TAG_CONFIG, type TagConfig } from './tag-config';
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
  it('shows gross and net weight with three decimals', () => {
    const html = render(data());
    const { gross, net } = TAG_CONFIG.weightLabels;
    expect(html).toContain(`>${gross}: 48.650<`);
    expect(html).toContain(`>${net}: 41.590<`);
  });
  it('prints the weight abbreviations and column split the config gives', () => {
    const html = render(data(), { ...TAG_CONFIG, weightLabels: { gross: 'G.Wt', net: 'N.Wt' }, leftColumnPct: 60 });
    expect(html).toContain('>G.Wt: 48.650<');
    expect(html).toContain('>N.Wt: 41.590<');
    expect(html).toContain('width:60%');
    expect(html).toContain('width:40%');
  });
  it('shows the eight fixed stone cells, zero as .000', () => {
    const html = render(data({ stones: [] }));
    for (const abbr of ['SW', 'KW', 'PW', 'BW', 'EW', 'RW', 'WS/AD', 'CW']) expect(html).toContain(`>${abbr}: .000<`);
    expect(render(data())).toContain('>SW: 7.060<');
  });
  it('shows the extra cells only when they are not zero', () => {
    const plain = render(data());
    for (const abbr of ['LS:', 'LSB:', 'SS:']) expect(plain).not.toContain(abbr);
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
  it('never prints a stone type that is not in the config', () => {
    const html = render(data({ stones: [{ type: 'Kemp', weightG: '3.3330' }] }));
    expect(html).not.toContain('Kemp');
    expect(html).not.toContain('3.333');
  });
  it('does not print name, purity or HUID', () => {
    const html = render(data());
    for (const part of ['Antique', 'HUID', '22K', '9X82K1']) expect(html).not.toContain(part);
  });
  it('leaves the neck empty', () => {
    expect(render(data())).toMatch(/<div class="tag-neck" style="height:6mm"><\/div>/);
  });
  it('shows the logo text when there is no image and the image when there is a path', () => {
    expect(render(data())).toContain('>JD<');
    const html = render(data(), { ...TAG_CONFIG, logo: { ...TAG_CONFIG.logo, imagePath: '/logo.png' } });
    expect(html).toContain('<img');
    expect(html).toContain('src="/logo.png"');
    expect(html).toContain('alt="JD"');
  });
  it('encodes and prints the item code the config chooses', () => {
    const html = render(data(), { ...TAG_CONFIG, itemCodeOf: () => 'A447444' });
    expect(html).toContain('aria-label="Barcode A447444"');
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
    expect(html).toContain(`width:${TAG_CONFIG.topPanel.widthMm}mm`);
    expect(html).toContain(`height:${labelHeightMm(TAG_CONFIG)}mm`);
    const small = render(data(), {
      ...TAG_CONFIG,
      topPanel: { ...TAG_CONFIG.topPanel, widthMm: 40, heightMm: 12 },
      bottomPanel: { ...TAG_CONFIG.bottomPanel, widthMm: 40, heightMm: 14 },
      neckMm: 4,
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
