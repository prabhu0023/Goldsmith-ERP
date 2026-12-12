/**
 * The one place the printed tag's size and layout live.
 *
 * The tag is a two-panel die-cut label: a top panel (barcode, gross and net weight, item code and
 * logo) stacked directly on a bottom panel (stone weights by type). The line between them is a
 * fold, so the neck is 0. A thin tail strip runs off one edge of the bottom panel; it is the tie
 * that attaches the tag to the piece.
 *
 * MEASURED-FROM-PHOTO: the panel size (31 x 20 mm), the zero neck and the tail (3 mm wide, 25 to 30
 * mm long, on the left of the bottom panel) were read off a photo of the owner's real tag against
 * a ruler. They are approximate. Confirm each with a caliper or ruler on the real sticker, then edit
 * this file and nothing else. Margins, fonts, logo size and the tail's height position are not
 * measured: they are working values.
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
/** The tail strip that runs off the bottom panel. It lies outside both panels. */
export interface TailConfig {
  /** false: the label has no tail and the page does not reserve space for one. */
  enabled: boolean;
  /**
   * true: the tail is drawn as an outline, as part of the sticker. false: the space is reserved and
   * left blank. Either way the page is wide enough for the tail whenever `enabled` is true.
   */
  printed: boolean;
  /** Which edge of the bottom panel the tail leaves. */
  side: 'left' | 'right';
  /** How far the tail runs out from the panel edge. */
  lengthMm: number;
  /** The thickness of the strip (its width across). */
  widthMm: number;
  /** The distance from the top of the bottom panel to the top of the strip. */
  topOffsetMm: number;
}
export interface TagConfig {
  topPanel: PanelConfig;
  bottomPanel: PanelConfig;
  /** The unprinted gap between the two panels. 0 when they are stacked directly and the line is a fold. */
  neckMm: number;
  tail: TailConfig;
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
   * The code that is both encoded in the barcode and printed under it: the ONE line to change to
   * encode a different field. Today it is the app's tag number (TAG-MMYY-NNNN, 13 characters), which
   * does NOT fit the 31 mm panel at a scannable bar width (see maxBarcodeChars and the fit tests).
   * The owner has not yet chosen between it and a short 7-character code like his old A831712, which
   * needs a real item-code field on the piece.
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
/** The narrowest bar the app allows, in printer dots. Below it jewellery tags stop scanning once scuffed. */
export const MIN_MODULE_DOTS = 2;
/**
 * The longest weight text each fit test assumes. A weight longer than this can be clipped by its
 * panel, so it is a limit of the label, not just of the test. Gross and net are 100000.000. A stone
 * cell is 999.999: a 28 mm panel cannot hold 100000.000 in a cell at a readable size.
 */
export const WORST_CASE_TEXT = { weight: '100000.000', stone: '999.999' } as const;
export const TAG_CONFIG: TagConfig = {
  // MEASURED-FROM-PHOTO (approximate, confirm with a caliper): each panel about 31 mm wide x 20 mm
  // tall, stacked directly, so about 41 mm in all. The margins are working values, not measured.
  topPanel: { widthMm: 31, heightMm: 20, marginMm: { top: 1, right: 1.5, bottom: 1, left: 1.5 } },
  bottomPanel: { widthMm: 31, heightMm: 20, marginMm: { top: 1, right: 1.5, bottom: 1, left: 1.5 } },
  neckMm: 0, // measured from photo: no neck, the line between the panels is a fold
  tail: {
    enabled: true,
    printed: false, // reserved blank until the owner says the tail is part of the printed sticker
    side: 'left', // measured from photo
    lengthMm: 28, // measured from photo: 25 to 30 mm, the middle is used
    widthMm: 3, // measured from photo
    topOffsetMm: 8.5, // NOT measured: centred on the 20 mm panel
  },
  gapMm: 0,
  fontMm: { weights: 2, code: 2, stones: 1.6 },
  weightLabels: { gross: 'GW', net: 'NW' },
  leftColumnPct: 43,
  cellGapMm: 1,
  weightDecimals: 3,
  zeroText: '.000',
  barcode: { heightMm: 7, dpi: 203, moduleDots: MIN_MODULE_DOTS, quietModules: 10 },
  itemCodeOf: (d) => d.tagNo,
  logo: { imagePath: null, text: 'JD', widthMm: 8, heightMm: 4, fontMm: 3 },
  // KW is KUNDAN weight (the owner confirmed). Un wt is the uncut weight, a Kundan-only cell that
  // prints only when it is not zero. The other abbreviations are the owner's old-tag list: S.Wt,
  // P.Wt, B.Wt, E.Wt, R.Wt, W.S/A.D, C.Wt, L.S.Wt, L.B.Wt, special stones.
  stoneFields: [
    { abbr: 'SW', stoneType: 'Stones', column: 'left' }, // S.Wt
    { abbr: 'KW', stoneType: 'Kundan weight', column: 'left' }, // K.Wt
    { abbr: 'PW', stoneType: 'Pearls', column: 'left' }, // P.Wt
    { abbr: 'BW', stoneType: 'Beads', column: 'left' }, // B.Wt
    { abbr: 'EW', stoneType: 'Real emerald', column: 'left' }, // E.Wt
    { abbr: 'RW', stoneType: 'Real ruby', column: 'right' }, // R.Wt
    { abbr: 'WS/AD', stoneType: 'White stone / AD', column: 'right' }, // W.S/A.D
    { abbr: 'CW', stoneType: 'Coral', column: 'right' }, // C.Wt
    { abbr: 'LS', stoneType: 'Lab stones', column: 'extra' }, // L.S.Wt
    { abbr: 'LSB', stoneType: 'Lab beads', column: 'extra' }, // L.B.Wt
    { abbr: 'SS', stoneType: 'Special green / red', column: 'extra' }, // special stones
    { abbr: 'Un wt', stoneType: 'Uncut', column: 'extra' }, // uncut weight, Kundan only
  ],
};
/** The width of the narrowest bar: a whole number of printer dots, so bars never blur. */
export const moduleMm = (c: TagConfig): number => (c.barcode.moduleDots * 25.4) / c.barcode.dpi;
/** The panel width inside its left and right margins. */
export const panelPrintableWidthMm = (p: PanelConfig): number => p.widthMm - p.marginMm.left - p.marginMm.right;
/** The panel height inside its top and bottom margins. */
export const panelPrintableHeightMm = (p: PanelConfig): number => p.heightMm - p.marginMm.top - p.marginMm.bottom;
/** The width of the two stacked panels: the wider of them. */
export const panelsWidthMm = (c: TagConfig): number => Math.max(c.topPanel.widthMm, c.bottomPanel.widthMm);
/** The space the tail adds to the label width: its length when there is a tail, else 0. */
export const tailReservedMm = (c: TagConfig): number => (c.tail.enabled ? c.tail.lengthMm : 0);
/** How far the panels start from the label's left edge: the tail's length when it is on the left. */
export const panelsLeftMm = (c: TagConfig): number => (c.tail.side === 'left' ? tailReservedMm(c) : 0);
/** The label width: the panels plus the tail, so the page never clips the tail. */
export const labelWidthMm = (c: TagConfig): number => panelsWidthMm(c) + tailReservedMm(c);
/** The label height: top panel, neck and bottom panel. The tail lies beside the bottom panel and adds none. */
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
/** Code 128 subset B modules for `chars` characters: start 11, 11 each, check 11, stop 13. */
export const code128Modules = (chars: number): number => 35 + 11 * chars;
/**
 * The most characters a Code 128 B barcode can have and still fit `printableWidthMm` with the
 * configured quiet zones, at `moduleDots` printer dots per narrow bar (default: the configured one).
 * Never rounds up. 0 means not even one character fits.
 */
export function maxBarcodeChars(c: TagConfig, printableWidthMm: number, moduleDots: number = c.barcode.moduleDots): number {
  const module = (moduleDots * 25.4) / c.barcode.dpi;
  const barModules = Math.floor(printableWidthMm / module + 1e-9) - 2 * c.barcode.quietModules;
  return Math.max(0, Math.floor((barModules - 35) / 11));
}
/**
 * The height the bottom panel's lines need: the longer column, plus one row for every extra cell.
 * That counts each extra on its own row, the worst case, since extras wrap.
 */
export const bottomContentHeightMm = (c: TagConfig): number => {
  const rows = Math.max(
    c.stoneFields.filter((f) => f.column === 'left').length,
    c.stoneFields.filter((f) => f.column === 'right').length,
  );
  const extras = c.stoneFields.filter((f) => f.column === 'extra').length;
  return (rows + extras) * c.fontMm.stones * LINE_HEIGHT;
};
