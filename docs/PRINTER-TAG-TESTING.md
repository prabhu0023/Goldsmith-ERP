# Printing tags: Windows and TVS testing guide

How to set up and test tag printing on a Windows PC with a TVS label printer. The print code is in `packages/web/src/components/stock/print/`. Every size lives in `tag-config.ts`.

## 1. What this does and does not do

- It calls the browser's `window.print()`. The person picks the printer in the print dialog.
- There is no connector, no USB access, no TSPL or other printer language, no silent printing and no printer discovery.
- The label is a two-panel die-cut label, about 31 mm wide and 20 mm tall per panel, stacked directly (no neck; the line between them is a fold), about 41 mm tall in all. The top panel prints the barcode, `GW:` (gross weight), `NW:` (net weight), and a row with the item code on the left and the logo on the right. The bottom panel prints the stone weights by type as `ABBR: weight` cells in two columns, then extra cells for lab stones, lab beads, special green / red and uncut weight when the piece has them. It has no price. A thin tail strip (about 3 mm wide, 25 to 30 mm long) runs off the left edge of the bottom panel. It is the tie that attaches the tag to the piece (section 5a).
- Name, purity, HUID, size and stone count are no longer printed, because the old tag has none of them. Wax and setting pcs are not printed either (the old tag has no slot).
- Weights print with 3 decimals, rounded half up from the 4 stored. A zero weight prints `.000`, the owner's old-tag style.
- Chrome on Windows is the supported target. Other browsers (Firefox, Safari, Edge on other systems) are untested.
- Printing changes no stock status. It calls no action on the server. Reprinting is always allowed.
- The app can only say "Sent to the print dialog". It cannot tell whether a label came out, so it never says so. Check the tag in your hand.
- The tag size in `tag-config.ts` (two panels of 31 mm x 20 mm, no neck, a 28 mm x 3 mm tail on the left of the bottom panel, 203 DPI) was measured from a photo of the owner's tag against a ruler. It is approximate. Confirm every size with a caliper or ruler on the real sticker, and confirm the printer and DPI, before relying on a print.
- **The barcode does not fit with the tag number.** A 13-character `TAG-MMYY-NNNN` needs about 49.5 mm at a 2-dot bar. The 31 mm panel gives 28 mm. A print today would cut the bars at the panel edge, and a cut barcode will not scan. See section 7. The fix is the owner's choice and is not made yet.

Where the buttons are:

- Stock, open a piece: **Print tag** (owner and staff, any piece status).
- Stock list: tick cards, then **Print Selected Tags**. One print dialog covers all ticked cards, in the order they were ticked.
- Parcel tagging, a saved piece: **Print label**. It prints the saved tag, so save first if you changed anything.

## 2. Windows setup

1. Install the TVS printer driver supplied for the model.
2. Open Printers and scanners, choose the printer, then Printing preferences.
3. Create a user-defined paper size equal to the label: width x height, where width is the panels plus the tail (31 + 28 = 59 mm today) and height is top panel + neck + bottom panel (41 mm today). For a continuous roll use the label plus the gap, which is width x (height + gapMm).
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
   - `neckMm`: the unprinted gap between the panels (0: the line between them is a fold).
   - `tail`: `enabled`, `printed`, `side` (`left` or `right`), `lengthMm`, `widthMm` and `topOffsetMm`. See section 5a.
   - `gapMm`: the spacing between labels on a continuous roll.
   - `fontMm`: `weights`, `code` and `stones`.
   - `weightLabels` (`GW` and `NW`), `leftColumnPct` (50, the bottom panel's left column share) and `cellGapMm` (1, kept between neighbouring cells). The fit tests read these values.
   - `weightDecimals` (3) and `zeroText` (`'.000'`; set `'0.000'` to change the zero style).
   - `barcode.heightMm`, `barcode.dpi`, `barcode.moduleDots` and `barcode.quietModules`.
   - `itemCodeOf`: the one-line choice of the code that is encoded in the barcode and printed.
   - `logo`: `imagePath`, `text`, `widthMm`, `heightMm` and `fontMm`.
   - `stoneFields`: the abbreviation table, with each stone type name and its column (`left`, `right` or `extra`).
   - `WORST_CASE_TEXT`: the longest weight text the fit tests assume (`100000.000` for gross and net, `999.999` for a stone cell).
2. Run `npm run test -w @goldsmith/web`.
3. Print one tag and measure it with a ruler: label width, each panel height, the neck, barcode height and margins.

Real tag numbers look like `TAG-MMYY-NNNN` (13 characters). They do not fit the 31 mm panel (section 7).
Fit tests in `TagPrintSheet.test.tsx` fail when something no longer fits, so run the web tests after editing `tag-config.ts`:
- Barcode: the bars are at least 2 dots (0.25 mm) wide with 10 quiet modules, and the longest code that fits is asserted (section 7). The test that the chosen code fits the printable width of each panel is marked `it.fails`: it is known to fail today. Once the chosen code fits, vitest reports that test as failed; remove the `.fails` then.
- Top panel: the widest `GW:` and `NW:` lines (`100000.000`), the code-and-logo row for the chosen code, and the content height all fit.
- Bottom panel: the widest cell fits its column at `999.999`, each extra cell fits the printable width, and the rows fit the printable height with every extra cell on its own row.
- Label size: width is the panels plus the tail, height is top panel + neck + bottom panel, and the tail lies inside the bottom panel's height.
These tests estimate text width with conservative Arial widths, not a browser, so a real print is still the proof. A stone weight of 1000 g or more does not fit its cell and is cut at the panel edge.
## 5. Pre-cut and continuous rolls

- Pre-cut or gap-sensed labels: `gapMm: 0`, driver paper size = the label.
- Continuous roll: `gapMm` = the spacing wanted between tags, driver paper size = width x (height + gapMm). The label is drawn at the top of each page.
- The page height is top panel + neck + bottom panel + `gapMm`. The neck is 0 today, so the panels touch at the fold.
- If labels drift down the roll, recalibrate the sensor first. Then change `gapMm` in 0.5 mm steps.
- Blank labels between tags mean the page is taller than the label. Check the driver paper size and `gapMm`.
- Text or barcode cut through at the edge means the page is shorter than the label, or the sensor is out of step.

## 5a. The tail strip
The tail is the tie that attaches the tag to the piece. It runs off the left edge of the bottom panel, outside both panels (about 3 mm wide, 25 to 30 mm long; 28 mm is used). All numbers are in `tail` in `tag-config.ts`.
- `enabled`: `false` means there is no tail and the page is only as wide as the panels.
- `printed`: `true` draws a thin outline of the strip as part of the sticker. `false` reserves the space and leaves it blank (the default).
- `side`: `left` or `right`. With `left`, the panels start `lengthMm` from the label's left edge.
- `topOffsetMm`: the distance from the top of the bottom panel to the strip. This is not measured (it is centred); measure it on the real tag.
Whenever `enabled` is `true`, the page width includes the tail, printed or blank, so nothing is clipped. If the driver paper size is only the 31 mm panel, set `enabled: false` or make the driver paper 59 mm wide.
## 6. DPI and bar width

- 203 DPI is 0.125 mm per dot. 300 DPI is 0.0847 mm per dot.
- The narrowest bar (module) must be a whole number of dots. `moduleDots` 2 at 203 DPI is 0.246 mm. `moduleDots` 3 at 300 DPI is 0.254 mm.
- Never go below 2 dots. Prefer 0.25 mm or wider for jewellery tags, which get scuffed.
- Keep a quiet zone of at least 10 modules on each side.
- Bar height: at least 6 mm, or 15 percent of the barcode width.
- Set `barcode.dpi` and `barcode.moduleDots` to match the printer. The browser and driver round fractional dots, which spoils bar widths.
- The barcode width depends on the length of the encoded code (see section 7).

## 7. Barcode format and fit
The barcode is Code 128, subset B, and encodes `itemCodeOf()` from `tag-config.ts`: that one line chooses what is encoded. Today it is the app's tag number (`TAG-MMYY-NNNN`, 13 characters). The owner's old tags use an item code like `A831712` (7 characters), which needs a real item-code field on the piece before `itemCodeOf` can return it. The owner has not decided between the two. Confirm the customer's scanner has Code 128 enabled.
**The 13-character tag number does not fit.** Code 128 B needs 35 + 11 x characters modules, plus 10 quiet modules each side. At 203 DPI:
| Module | Width | Printable width | Longest code that fits |
| --- | --- | --- | --- |
| 2 dots | 0.25 mm | 28 mm (the 31 mm panel) | 5 characters |
| 1.5 dots | 0.19 mm | 28 mm (the 31 mm panel) | 8 characters |
| 2 dots | 0.25 mm | 52 mm (the old 56 mm placeholder) | 13 characters |
- `TAG-0526-0001` at 2 dots needs about 49.5 mm; the panel gives 28 mm.
- Even the 7-character `A831712` needs about 33 mm at 2 dots, more than 28 mm. It fits only with bars narrower than the scannable floor, less quiet zone, or wider media.
- Do not shrink the bars to fit. The config refuses fewer than 2 dots (0.25 mm). 1.5 dots is shown only to give the number; a 203 DPI printer cannot print half a dot and it is not a recommended setting.
- Printing with the tag number today cuts the bars at the panel edge. Do not print a label for use until the owner chooses: a code of at most 5 characters, wider media, or another barcode type (none is built).
`maxBarcodeChars` in `tag-config.ts` computes these numbers, and the fit test asserts them.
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
- [ ] Fold: the label folds on the line between the panels, and no text or bar crosses it.
- [ ] Tail: the tail strip is where the config puts it (side, length, thickness, height) and nothing is cut off the page.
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
| KW | Kundan weight (confirmed by the owner) | left |
| PW | Pearls | left |
| BW | Beads | left |
| EW | Real emerald | left |
| RW | Real ruby | right |
| WS/AD | White stone / AD | right |
| CW | Coral | right |
| LS | Lab stones | extra |
| LSB | Lab beads | extra |
| SS | Special green / red | extra |
| Un wt | Uncut (Kundan only) | extra |

Cells in the left and right columns always print, with zero as `.000`. Extra cells print only when the weight is not zero; they wrap onto further rows. The Un wt cell is the uncut weight, kept as its own Kundan-only line.
Kundan weight is a stone type like the others (name `Kundan weight`, grams, Kundan pieces only, last on the tag page's stone list). It is added up into the stone weight and taken off the gross, so it reduces the pure gold like pearls or stones do, and it counts in the parcel match. Run `npm run db:migrate` so existing shops get it. A stone type that no field names is not printed: add it to `stoneFields`.

Weights print with 3 decimals, rounded half up from the 4 stored. Zero prints `.000`.

## 10. Open points and what is not built

Open points to settle:
- The barcode value and fit: the 13-character tag number does not fit (section 7). Choose a short code of at most 5 characters, or other media
- Whether Kundan weight is deducted from the gross like other stone weights (it is today)
- The panel sizes, the zero neck and the tail (25 or 30 mm long, thickness, height position, printed or blank) are from a photo; confirm with a caliper
- Whether the tail is part of the printed sticker or blank, and whether the driver paper is 59 mm wide
- Stone cells print up to `999.999` g; heavier is cut at the panel edge
- The stone font is small (1.6 mm, about 4.5 pt); check legibility on a test print
- The label stock
- The logo file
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
