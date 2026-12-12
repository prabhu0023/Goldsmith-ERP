import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { findCurrency } from '../../../test-support/currency';
import type { PieceFacts } from '../stock-queries';
import { code128Bars } from './code128';
import { TAG_CONFIG } from './tag-config';
import { TagLabel, type TagLabelData, toTagLabel } from './TagLabel';

const data = (over: Partial<TagLabelData> = {}): TagLabelData => ({
  tagNo: 'TAG-9101',
  name: 'Antique Kundan Choker',
  purity: '22K',
  huid: '9X82K1',
  grossG: '48.6500',
  stoneG: '7.0600',
  netG: '41.5900',
  stoneCount: 5,
  size: '16 in adjustable dori',
  ...over,
});
const render = (d: TagLabelData, config?: Parameters<typeof TagLabel>[0]['config']) => renderToStaticMarkup(<TagLabel data={d} config={config} />);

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
    stones: [],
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
  it('shows name, purity, HUID and the three weights', () => {
    const html = render(data());
    for (const part of ['Antique Kundan Choker', '22K', 'HUID 9X82K1', 'Gross 48.6500 g', 'Net 41.5900 g', 'Stone 7.0600 g']) {
      expect(html).toContain(part);
    }
  });
  it('shows the stone count and size when set and leaves them out when null', () => {
    expect(render(data())).toContain('5 stones');
    expect(render(data())).toContain('16 in adjustable dori');
    const bare = render(data({ stoneCount: null, size: null }));
    expect(bare).not.toContain('stones');
    expect(bare).not.toContain('adjustable');
    expect(render(data({ stoneCount: 1, size: null }))).toContain('1 stone');
  });
  it('leaves the HUID out when there is none', () => {
    for (const huid of [null, '']) {
      const html = render(data({ huid }));
      expect(html).not.toContain('HUID');
      expect(html).not.toContain('not entered');
    }
  });
  it('shows no price and no currency', () => {
    const html = render(data());
    expect(findCurrency(html)).toBeNull();
    for (const word of ['\u20B9', 'Rs', 'INR', 'price', 'value']) expect(html).not.toContain(word);
  });
  it('is the size of the config in millimetres', () => {
    const html = render(data());
    expect(html).toContain(`width:${TAG_CONFIG.widthMm}mm`);
    expect(html).toContain(`height:${TAG_CONFIG.heightMm}mm`);
    const small = render(data(), { ...TAG_CONFIG, widthMm: 40, heightMm: 30 });
    expect(small).toContain('width:40mm');
    expect(small).toContain('height:30mm');
  });
});

describe('toTagLabel', () => {
  it('maps a piece and takes net from pureGoldG', () => {
    expect(toTagLabel(facts())).toEqual({
      tagNo: 'TAG-8841',
      name: 'Antique Kundan Choker',
      purity: '22K',
      huid: '9X82K1',
      grossG: '48.6500',
      stoneG: '7.0600',
      netG: '41.5900',
      stoneCount: 5,
      size: '16 in adjustable dori',
    });
  });
  it('turns missing text into null', () => {
    const label = toTagLabel(facts({ purity: null, huid: '  ', stoneCount: null, size: null }));
    expect(label).toMatchObject({ purity: null, huid: null, stoneCount: null, size: null });
  });
});
