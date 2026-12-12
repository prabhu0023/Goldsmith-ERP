/**
 * The one place the printed tag's size and layout live.
 *
 * These values are illustrative placeholders. They are NOT the confirmed customer tag size. Once the
 * real label size, printer DPI and roll type are known, edit this file and nothing else.
 *
 * Every length is in millimetres, including the font sizes.
 *
 * gapMm: 0 for pre-cut or gap-sensed labels, where the driver paper size equals the label. For a
 * continuous roll, set it to the spacing wanted between tags: the page height becomes
 * heightMm + gapMm and the label is drawn at the top of the page.
 */
export interface TagConfig {
  widthMm: number;
  heightMm: number;
  gapMm: number;
  marginMm: { top: number; right: number; bottom: number; left: number };
  fontMm: { name: number; tagNo: number; detail: number; weights: number };
  /** The space between the gross, net and stone weights, which always share one line. */
  weightsGapMm: number;
  barcode: {
    heightMm: number;
    /** Printer resolution in dots per inch. */
    dpi: number;
    /** Printer dots in the narrowest bar. */
    moduleDots: number;
    /** Empty modules kept clear on each side of the bars. */
    quietModules: number;
  };
}

/** Line height, as a multiple of the font size, of every text line on the label. */
export const LINE_HEIGHT = 1.15;

export const TAG_CONFIG: TagConfig = {
  widthMm: 56,
  heightMm: 25,
  gapMm: 0,
  marginMm: { top: 1.5, right: 2, bottom: 1.5, left: 2 },
  fontMm: { name: 2.6, tagNo: 2.8, detail: 2.2, weights: 2 },
  weightsGapMm: 1,
  barcode: { heightMm: 7, dpi: 203, moduleDots: 2, quietModules: 10 },
};

/** The width of the narrowest bar: a whole number of printer dots, so bars never blur. */
export const moduleMm = (c: TagConfig): number => (c.barcode.moduleDots * 25.4) / c.barcode.dpi;

/** The page height the driver is given: the label plus the gap below it. */
export const pageHeightMm = (c: TagConfig): number => c.heightMm + c.gapMm;

/** The label width inside its left and right margins. */
export const printableWidthMm = (c: TagConfig): number => c.widthMm - c.marginMm.left - c.marginMm.right;

/** The label height inside its top and bottom margins. */
export const printableHeightMm = (c: TagConfig): number => c.heightMm - c.marginMm.top - c.marginMm.bottom;
