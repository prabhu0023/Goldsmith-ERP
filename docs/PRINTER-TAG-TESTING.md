# Printing tags: Windows and TVS testing guide

How to set up and test tag printing on a Windows PC with a TVS label printer. The print code is in `packages/web/src/components/stock/print/`. Every size lives in `tag-config.ts`.

## 1. What this does and does not do

- It calls the browser's `window.print()`. The person picks the printer in the print dialog.
- There is no connector, no USB access, no TSPL or other printer language, no silent printing and no printer discovery.
- The label is a two-panel die-cut label. The top panel prints the barcode, `GW:` (gross weight), `NW:` (net weight), and a row with the item code on the left and the logo on the right. A neck between the panels prints nothing. The bottom panel prints the stone weights by type as `ABBR: weight` cells in two columns, then one extra row for lab stones, lab beads and special green / red when the piece has them. It has no price.
- Name, purity, HUID, size and stone count are no longer printed, because the old tag has none of them. Wax and setting pcs are not printed either (the old tag has no slot).
- Weights print with 3 decimals, rounded half up from the 4 stored. A zero weight prints `.000`, the owner's old-tag style.
- Chrome on Windows is the supported target. Other browsers (Firefox, Safari, Edge on other systems) are untested.
- Printing changes no stock status. It calls no action on the server. Reprinting is always allowed.
- The app can only say "Sent to the print dialog". It cannot tell whether a label came out, so it never says so. Check the tag in your hand.
- The tag size in `tag-config.ts` (two panels of 56 mm x 19 mm with a 6 mm neck, 203 DPI) is a placeholder. The real tag size is still unconfirmed. Confirm the label size, printer and DPI before relying on a print.

Where the buttons are:

- Stock, open a piece: **Print tag** (owner and staff, any piece status).
- Stock list: tick cards, then **Print Selected Tags**. One print dialog covers all ticked cards, in the order they were ticked.
- Parcel tagging, a saved piece: **Print label**. It prints the saved tag, so save first if you changed anything.

## 2. Windows setup

1. Install the TVS printer driver supplied for the model.
2. Open Printers and scanners, choose the printer, then Printing preferences.
3. Create a user-defined paper size equal to the label: width x height, where height is top panel + neck + bottom panel. For a continuous roll use the label plus the gap, which is width x (height + gapMm).
4. Set the media type to match the roll: label with gaps, continuous, or black mark.
5. Set darkness and speed. Start in the middle and adjust after a test print.
6. After loading a roll, run the printer's media calibration or auto-sense.
7. Keep the driver paper size and `tag-config.ts` identical. If one changes, change the other.

## 3. Chrome print dialog

| Setting | Value |
| --- | --- |
| Destination | The TVS printer |
| Paper size | The label size created in the driver |
| Margins | None |
| Scale | Default / 100%. Never "Fit to page" |
| Headers and footers | Off |
| Background graphics | On |
| Pages | One label per page |
| Layout | Portrait, unless the label is landscape in the driver |

If a label prints blank or shrunken, check Scale and Margins first.

## 4. Changing tag-config.ts after the tag size is confirmed

1. Edit only `packages/web/src/components/stock/print/tag-config.ts`. The fields are:
   - `topPanel` and `bottomPanel`: each has `widthMm`, `heightMm` and `marginMm` (top, right, bottom, left).
   - `neckMm`: the unprinted gap between the panels.
   - `gapMm`: the spacing between labels on a continuous roll.
   - `fontMm`: `weights`, `code` and `stones`.
   - `weightLabels` (`GW` and `NW`), `leftColumnPct` (50, the bottom panel's left column share) and `cellGapMm` (1, kept between neighbouring cells). The fit tests read these values.
   - `weightDecimals` (3) and `zeroText` (`'.000'`; set `'0.000'` to change the zero style).
   - `barcode.heightMm`, `barcode.dpi`, `barcode.moduleDots` and `barcode.quietModules`.
   - `itemCodeOf`: the one-line choice of the code that is encoded in the barcode and printed.
   - `logo`: `imagePath`, `text`, `widthMm`, `heightMm` and `fontMm`.
   - `stoneFields`: the abbreviation table, with each stone type name and its column (`left`, `right` or `extra`).
2. Run `npm run test -w @goldsmith/web`.
3. Print one tag and measure it with a ruler: label width, each panel height, the neck, barcode height and margins.

Real tag numbers look like `TAG-MMYY-NNNN` (13 characters). With the placeholder values (56 mm panels, 52 mm printable, 2-dot bars at 203 DPI) the barcode and its quiet zones need about 49.6 mm, so a real tag fits with its full quiet zones.

Fit tests in `TagPrintSheet.test.tsx` fail when something no longer fits, so run the web tests after editing `tag-config.ts`:

- The barcode with quiet zones for `TAG-9101`, `TAG-0526-0001` and `TAG-1299-9999` fits each panel's printable width.
- Top panel: the widest `GW:` and `NW:` lines (`100000.000`), the code-and-logo row, and the content height all fit.
- Bottom panel: the widest cell fits half the printable width, the extra row with all three extras at worst-case weight fits the printable width, and the rows fit the printable height.
- The label height equals top panel + neck + bottom panel.

These tests estimate text width with conservative Arial widths, not a browser, so a real print is still the proof. The real tag size is still unconfirmed.

## 5. Pre-cut and continuous rolls

- Pre-cut or gap-sensed labels: `gapMm: 0`, driver paper size = the label.
- Continuous roll: `gapMm` = the spacing wanted between tags, driver paper size = width x (height + gapMm). The label is drawn at the top of each page.
- The page height is top panel + neck + bottom panel + `gapMm`. The neck prints nothing; it is blank space between the panels.
- If labels drift down the roll, recalibrate the sensor first. Then change `gapMm` in 0.5 mm steps.
- Blank labels between tags mean the page is taller than the label. Check the driver paper size and `gapMm`.
- Text or barcode cut through at the edge means the page is shorter than the label, or the sensor is out of step.

## 6. DPI and bar width

- 203 DPI is 0.125 mm per dot. 300 DPI is 0.0847 mm per dot.
- The narrowest bar (module) must be a whole number of dots. `moduleDots` 2 at 203 DPI is 0.246 mm. `moduleDots` 3 at 300 DPI is 0.254 mm.
- Never go below 2 dots. Prefer 0.25 mm or wider for jewellery tags, which get scuffed.
- Keep a quiet zone of at least 10 modules on each side.
- Bar height: at least 6 mm, or 15 percent of the barcode width.
- Set `barcode.dpi` and `barcode.moduleDots` to match the printer. The browser and driver round fractional dots, which spoils bar widths.
- The barcode width depends on the length of the encoded code (see section 7). A 13-character tag number sizes the width; a 7-character code like `A447444` needs less.

## 7. Barcode format

The barcode is Code 128, subset B, and encodes `itemCodeOf()` from `tag-config.ts`. Today that is the app's tag number (`TAG-MMYY-NNNN`, 13 characters). The owner's old tags use an item code like `A447444`, which needs a real item-code field on the piece before `itemCodeOf` can return it. Confirm the customer's scanner has Code 128 enabled. The scanner's configured format is an open point.

## 8. Physical scan test

On-screen barcode rendering is not proof of scannability. Only a physical scan of a printed label is.

Checklist, with a real scanner:

- [ ] Print a sample such as `TAG-9101`. The scanner returns the exact text, with the prefix and hyphen and no extra characters.
- [ ] Scan at normal counter distance.
- [ ] Scan at an angle.
- [ ] Scan after rubbing the label with a thumb.
- [ ] Scan under shop light and in the showcase light.
- [ ] Scan 20 consecutive labels with zero misreads.
- [ ] Print a multi-select job of 5 tags. Confirm 5 labels, in the order ticked, with no blank label between them.
- [ ] Reprint the same tag and compare it with the first.
- [ ] Confirm no price appears on any label.
- [ ] Neck position: the neck sits where the label folds or tears, and no text or bar falls in it.
- [ ] Die-cut alignment: each panel sits inside its die-cut shape with even margins, across a run of 20 labels.
- [ ] Zero style: zero weights read `.000` as on the old tag, or `0.000` if the owner changes it.
- [ ] Record the printer model, DPI, label size, roll type, driver version and Chrome version.

## 9. Logo, abbreviations and weights

Logo:

- Drop the logo file in `packages/web/public/` and set `logo.imagePath` to its URL, for example `'/logo.png'`. Never import it from `src/assets/images`.
- While `imagePath` is `null`, the label prints the text `JD` in bold. The same text shows if the image fails to load.
- The app loads the image once before the print dialog opens, but the browser may still not have it ready, so test-print after changing it.

Abbreviations (the owner's old-tag list), set in `stoneFields`:

| Abbreviation | Stone type | Column |
| --- | --- | --- |
| SW | Stones | left |
| KW | Uncut (assumed, unconfirmed) | left |
| PW | Pearls | left |
| BW | Beads | left |
| EW | Real emerald | left |
| RW | Real ruby | right |
| WS/AD | White stone / AD | right |
| CW | Coral | right |
| LS | Lab stones | extra |
| LSB | Lab beads | extra |
| SS | Special green / red | extra |

Cells in the left and right columns always print, with zero as `.000`. Extra cells print only when the weight is not zero. A stone type that no field names is not printed: add it to `stoneFields`.

Weights print with 3 decimals, rounded half up from the 4 stored. Zero prints `.000`.

## 10. Open points and what is not built

Open points to settle:

- The meaning of KW (assumed to be Uncut)
- The real panel sizes and the neck gap
- The label stock
- The logo file
- The barcode value: the tag number, or an A-style item code that needs a real item-code field
- `.000` or `0.000` for zero
- Whether dropping name, purity and HUID from the tag is right
- Wax and setting pcs are not printed (the old tag has no slot)
- Stone types outside `stoneFields` are not printed
- Kundan fields are not required to save
- The printer model
- The printer DPI
- The scanner's barcode format
- The roll type (pre-cut, gap-sensed, continuous, black mark)

Phase 2, not built:

- A `label_prints` table and API recording who printed what and when (EP-36-S8 AC3, EP-36-S9 AC1)
- Print history and reprint counts
- A device registry

EP-36-S10 (the parcel sheet from the match screen) is not part of this.
