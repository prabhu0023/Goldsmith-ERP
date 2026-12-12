/**
 * The one place the printed tag's size and layout live.
 *
 * The tag is a two-panel die-cut label: a top panel (barcode, gross and net weight, item code and
 * logo), an unprinted neck, and a bottom panel (stone weights by type). All panel sizes below are
 * illustrative placeholders. They are NOT the confirmed customer label size. Once the real label
 * is known, edit this file and nothing else.
 *
 * Every length is in millimetres, including the font sizes.
 *
 * gapMm: 0 for pre-cut or gap-sensed labels, where the driver paper size equals the label. For a
 * continuous roll, set it to the spacing wanted between tags: the page height becomes
 * labelHeightMm + gapMm and the label is drawn at the top of the page.
 */
export interface PanelConfig {
  widthMm: number;
  heightMm: number;
  marginMm: { top: number; right: number; bottom: number; left: number };
}
/** One stone-weight cell: the abbreviation printed, the stone type it sums, and where it prints. */
export interface StoneField {
  abbr: string;
  /** The stone type NAME as it is in the shop's reference data (matched ignoring case and spacing). */
  stoneType: string;
  /** left and right always print (zero shows the zero text); extra prints only when the weight is not zero. */
  column: 'left' | 'right' | 'extra';
}
export interface TagConfig {
  topPanel: PanelConfig;
  bottomPanel: PanelConfig;
  /** The unprinted gap between the two panels (the die-cut neck). */
  neckMm: number;
  /** The spacing between labels on a continuous roll; 0 for pre-cut labels. */
  gapMm: number;
  fontMm: { weights: number; code: number; stones: number };
  /** The abbreviations printed before the top panel's gross and net weights. */
  weightLabels: { gross: string; net: string };
  /** The share of the bottom panel's width taken by the left column; the right column takes the rest. */
  leftColumnPct: number;
  /** The space kept between neighbouring cells of a row (the code and logo, the extra cells). */
  cellGapMm: number;
  /** Decimals printed on every weight. The stored four are rounded half up to this. */
  weightDecimals: number;
  /** What a zero weight prints. The owner's old tag prints '.000'; set '0.000' to change. */
  zeroText: string;
  barcode: {
    heightMm: number;
    /** Printer resolution in dots per inch. */
    dpi: number;
    /** Printer dots in the narrowest bar. */
    moduleDots: number;
    /** Empty modules kept clear on each side of the bars. */
    quietModules: number;
  };
  /**
   * The code that is both encoded in the barcode and printed under it. Today it is the app's tag
   * number. The owner's old tags use an item code like A447444, which needs a real item-code field
   * on the piece; when one exists, change this one line.
   */
  itemCodeOf: (d: { tagNo: string }) => string;
  logo: {
    /** A URL under packages/web/public/ (never an import), or null to print the text. */
    imagePath: string | null;
    text: string;
    widthMm: number;
    heightMm: number;
    fontMm: number;
  };
  stoneFields: readonly StoneField[];
}
/** Line height, as a multiple of the font size, of every text line on the label. */
export const LINE_HEIGHT = 1.15;
export const TAG_CONFIG: TagConfig = {
  // Placeholder sizes, NOT confirmed: both panels 56 mm wide, 19 mm high, with a 6 mm neck.
  topPanel: { widthMm: 56, heightMm: 19, marginMm: { top: 1.5, right: 2, bottom: 1.5, left: 2 } },
  bottomPanel: { widthMm: 56, heightMm: 19, marginMm: { top: 1.5, right: 2, bottom: 1.5, left: 2 } },
  neckMm: 6,
  gapMm: 0,
  fontMm: { weights: 2, code: 2.8, stones: 1.8 },
  weightLabels: { gross: 'GW', net: 'NW' },
  leftColumnPct: 50,
  cellGapMm: 1,
  weightDecimals: 3,
  zeroText: '.000',
  barcode: { heightMm: 7, dpi: 203, moduleDots: 2, quietModules: 10 },
  itemCodeOf: (d) => d.tagNo,
  logo: { imagePath: null, text: 'JD', widthMm: 10, heightMm: 4, fontMm: 3 },
  // The abbreviations are the owner's old-tag list: S.Wt, K.Wt, P.Wt, B.Wt, E.Wt, R.Wt, W.S/A.D, C.Wt,
  // L.S.Wt, L.B.Wt, S.Wt (special). KW = Uncut is an UNCONFIRMED assumption.
  stoneFields: [
    { abbr: 'SW', stoneType: 'Stones', column: 'left' }, // S.Wt
    { abbr: 'KW', stoneType: 'Uncut', column: 'left' }, // K.Wt, assumed to be Uncut (unconfirmed)
    { abbr: 'PW', stoneType: 'Pearls', column: 'left' }, // P.Wt
    { abbr: 'BW', stoneType: 'Beads', column: 'left' }, // B.Wt
    { abbr: 'EW', stoneType: 'Real emerald', column: 'left' }, // E.Wt
    { abbr: 'RW', stoneType: 'Real ruby', column: 'right' }, // R.Wt
    { abbr: 'WS/AD', stoneType: 'White stone / AD', column: 'right' }, // W.S/A.D
    { abbr: 'CW', stoneType: 'Coral', column: 'right' }, // C.Wt
    { abbr: 'LS', stoneType: 'Lab stones', column: 'extra' }, // L.S.Wt
    { abbr: 'LSB', stoneType: 'Lab beads', column: 'extra' }, // L.B.Wt
    { abbr: 'SS', stoneType: 'Special green / red', column: 'extra' }, // special stones
  ],
};
/** The width of the narrowest bar: a whole number of printer dots, so bars never blur. */
export const moduleMm = (c: TagConfig): number => (c.barcode.moduleDots * 25.4) / c.barcode.dpi;
/** The panel width inside its left and right margins. */
export const panelPrintableWidthMm = (p: PanelConfig): number => p.widthMm - p.marginMm.left - p.marginMm.right;
/** The panel height inside its top and bottom margins. */
export const panelPrintableHeightMm = (p: PanelConfig): number => p.heightMm - p.marginMm.top - p.marginMm.bottom;
/** The label width: the wider of the two panels. */
export const labelWidthMm = (c: TagConfig): number => Math.max(c.topPanel.widthMm, c.bottomPanel.widthMm);
/** The label height: top panel, neck and bottom panel. */
export const labelHeightMm = (c: TagConfig): number => c.topPanel.heightMm + c.neckMm + c.bottomPanel.heightMm;
/** The page height the driver is given: the label plus the gap below it. */
export const pageHeightMm = (c: TagConfig): number => labelHeightMm(c) + c.gapMm;
/**
 * A conservative text width in millimetres, so a test can bound a line without a browser. Digits are
 * 0.556 em (Arial); every other character is counted at 0.78 em, wider than any character used here.
 */
export const estimateTextWidthMm = (text: string, fontMm: number): number =>
  [...text].reduce((sum, ch) => sum + (/\d/.test(ch) ? 0.556 : 0.78), 0) * fontMm;
/** The height the top panel's lines need: barcode, gross line, net line, then the code and logo row. */
export const topContentHeightMm = (c: TagConfig): number =>
  c.barcode.heightMm + 2 * c.fontMm.weights * LINE_HEIGHT + Math.max(c.fontMm.code * LINE_HEIGHT, c.logo.heightMm);
/** The height the bottom panel's lines need: the longer column, plus one row for the extra cells. */
export const bottomContentHeightMm = (c: TagConfig): number => {
  const rows = Math.max(
    c.stoneFields.filter((f) => f.column === 'left').length,
    c.stoneFields.filter((f) => f.column === 'right').length,
  );
  return (rows + 1) * c.fontMm.stones * LINE_HEIGHT;
};
