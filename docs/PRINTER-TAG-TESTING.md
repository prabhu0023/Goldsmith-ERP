# Printing tags: Windows and TVS testing guide

How to set up and test tag printing on a Windows PC with a TVS label printer. The print code is in `packages/web/src/components/stock/print/`. Every size lives in `tag-config.ts`.

## 1. What this does and does not do

- It calls the browser's `window.print()`. The person picks the printer in the print dialog.
- There is no connector, no USB access, no TSPL or other printer language, no silent printing and no printer discovery.
- The label is a two-panel die-cut label. The label is 30 mm wide and 40 mm tall (the owner's stated size): two panels of 30 x 20 mm stacked directly (no neck; the line between them is a fold). Everything on a panel sits at a fixed position in millimetres from the panel's top left corner, so nothing wraps or moves when a value is longer or shorter.
  - The layout copies the owner's printed tag (photo of A831712 against a ruler). Weights print as `GW:.000`, with no space after the colon.
  - Top panel: the barcode (bars about 2.5 mm from the top and left, 3 mm tall), then three text rows at a 3.6 mm line pitch, 1 mm from the left edge: `GW:` (gross weight), `NW:` (net weight) and the item code (the full tag number, `TAG-MMYY-NNNN`), and the stone weights follow 2.3 mm under them (half the old tag's space). Space for the logo is kept at the bottom right of the tag, under the stone weights. The logo is pre-printed on the label stock, so the app prints no logo text (no `JD`) unless `logo.imagePath` is set.
  - Bottom panel: stone weights as `ABBR: weight`, rows 3.1 mm apart, 1 mm from the left edge. Left column: SW, KW, PW, BW, EW. Right column, starting at 47 percent of the panel width: RW, WS/AD, CW. Extra cells (LS, LSB, SS, Un wt) print only when not zero, in the free right-column rows and one more row below.
  - It has no price.
  - A thin tail strip (about 27 mm long and 2 mm wide, vertically centred on the bottom panel) runs off the left edge of the bottom panel. It is outside the 30 x 40 mm label, so the page does not reserve width for it (`tail.enabled` is `false`). It is the tie that attaches the tag to the piece (section 5a).
- Name, purity, HUID, size and stone count are no longer printed, because the old tag has none of them. Wax and setting pcs are not printed either (the old tag has no slot).
- Weights print with 3 decimals, rounded half up from the 4 stored. A zero weight prints `.000`, the owner's old-tag style.
- Chrome on Windows is the supported target. Other browsers (Firefox, Safari, Edge on other systems) are untested.
- Printing changes no stock status. It calls no action on the server. Reprinting is always allowed.
- The app can only say "Sent to the print dialog". It cannot tell whether a label came out, so it never says so. Check the tag in your hand.
- Every size and position in `tag-config.ts` was measured from a photo of the owner's tag against a ruler, to about +-1 mm, and is marked MEASURED-FROM-PHOTO there. Values not measured are marked WORKING VALUE. Confirm each with a caliper or ruler on a real printed sticker before relying on a print. The printer is 203 DPI (confirmed by the owner): one dot is 0.125 mm.
- **The barcode carries the tag number as 8 digits, not as text.** A tag `TAG-MMYY-NNNN` is encoded as the digits `MMYYNNNN` (`TAG-0526-0001` is `05260001`) in Code 128 subset C. The full `TAG-MMYY-NNNN` is printed as text on the item-code row. A scanner reads the 8 digits; the stock-out scan box and the stock search turn them back into the tag (section 7). A tag that is not in this format (older `TAG-9404`, hand-typed) has no digits-only form: it is encoded in full in Code 128 B, which is wider than the barcode box and is cut off at the box. The print still goes ahead, but that barcode will not scan (section 7).

Where the buttons are:

- Stock, open a piece: **Print tag** (owner and staff, any piece status).
- Stock list: tick cards, then **Print Selected Tags**. One print dialog covers all ticked cards, in the order they were ticked.
- Parcel tagging, a saved piece: **Print label**. It prints the saved tag, so save first if you changed anything.

## 2. Windows setup

1. Install the TVS printer driver supplied for the model.
2. Open Printers and scanners, choose the printer, then Printing preferences.
3. Create a user-defined paper size for the whole 2-up roll: the full roll width x one label's height (40 mm). The app prints on the right-hand label of it (section 3). If `paper.widthMm` is set to `null`, the paper size is instead the tag itself: 30 mm wide (57 mm if the tail is turned on) x 40 mm tall. With `rotation` 90 or 270, the paper size is turned: 40 mm wide x 30 mm tall. With `paper.widthMm` set, the width is the paper width. For a continuous roll use the label plus the gap, which is width x (height + gapMm).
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
| Layout | Leave as Chrome sets it. The page size comes from the app (40 x 30 mm today) |

If a label prints blank or shrunken, check Scale and Margins first.

**Date, time, title or address printed on the tag.** Those are Chrome's headers and footers, not part of the label. The label's stylesheet sets every page margin to 0, which leaves Chrome no room for them. If they still print: set Margins to None and untick Headers and footers under More settings. Chrome remembers both for the next print.

**Direction and place on the paper.** The roll is 2-up: a left and a right label side by side. The tag prints only on the right-hand label. The app sets no page size (`paper.widthMm: 'driver'`): the page is whatever paper the printer driver is set to, and the whole tag (30 x 40 mm, upright, `rotation: 0`) is placed against the right edge of it (`paper.align: 'right'`). Set the driver paper size to the whole roll width (both labels and the liner between them) x one label's height. If the tag sits a little in from the right label's edge, set `paper.edgeMm` to the width of liner showing right of the right label. `paper.align: 'left'` puts it on the left label instead. A number for `paper.widthMm` sets the page to that width; `null` sets it to the tag's own size.

**The last rows (EW) print on a second page.** The driver paper is shorter than the tag. The tag is 40 mm tall. Its margins are half the old tag's (1.15 mm above the barcode, 2.3 mm between the tag number and the stone weights), and the last fixed row (EW) ends 33.25 mm from the top. Set the driver paper height to the full label height (40 mm), and keep Chrome's Margins at None and Scale at Default.

**Tag printed in the middle of the paper, with a date and time.** Both mean Chrome is not using the app's page size. It has put the 40 x 30 mm page on a different paper size, centred it, and used its own margins, where it prints the date, time, title and address. Fix it in the print dialog: Paper size the same as the driver paper (40 x 30 mm), Margins None, Scale Default, and under More settings untick Headers and footers. The app cannot switch Chrome's headers off itself; it can only leave no margin for them, which it does.

## 4. Changing tag-config.ts after the tag size is confirmed

1. Edit only `packages/web/src/components/stock/print/tag-config.ts`. The fields are:
   - `topPanel` and `bottomPanel`: each has `widthMm` and `heightMm` (30 x 16.6 and 30 x 23.4: the old tag's margins halved).
   - `neckMm`: the unprinted gap between the panels (0: the line between them is a fold).
   - `tail`: `enabled` (false), `printed`, `side` (`left` or `right`), `lengthMm` (27), `widthMm` (2) and `centreFromBottomMm` (10). See section 5a.
   - `gapMm`: the spacing between labels on a continuous roll.
   - `rotation`: 0 (today: upright 30 x 40 mm page), 90 or 270 (tag turned onto a 40 x 30 mm page). How the label is turned on the page (section 3).
   - `paper`: `widthMm` (`'driver'` today: the driver's paper), `align` (`right` today) and `edgeMm` (0 today). Where the whole tag sits on the roll (section 3).
   - `fontMm`: `weights` (3.13) and `code` (2.73): 2 px larger than the old tag's 2.6 and 2.2. `stones` (2.1): the old tag's size, the largest at which `WS/AD:999.999` still fits its column. `stonesFontWeight` (700): the stone cells print bold so they are not faint next to GW and NW.
   - `weightLabels` (`GW` and `NW`) and `separator` (`:`, so it prints `GW:.000` with no space, as the old tag does).
   - `topText`: `leftMm` (1), `firstRowTopMm` (4.65) and `rowPitchMm` (3.6) of the three top rows.
   - `stones`: `leftMm` (1), `rightColumnPct` (47), `firstRowTopMm` (1.15) and `rowPitchMm` (3.1) of the bottom panel.
   - `weightDecimals` (3) and `zeroText` (`'.000'`; set `'0.000'` to change the zero style).
   - `barcode`: the box (`leftMm`, `topMm`, `widthMm`, `heightMm`) and `dpi` (203), `moduleDots` (2) and `quietModules` (10). The box width includes the quiet zones.
   - `itemCodeOf`: the text printed on the item-code row (the full tag number).
   - `barcodeOf`: what the barcode encodes, and in which Code 128 subset.
   - `logo`: `imagePath`, `text`, `widthMm`, `heightMm`, `fontMm`, `rightMm` and `bottomMm`.
   - `stoneFields`: the abbreviation table, with each stone type name and its column (`left`, `right` or `extra`).
   - `WORST_CASE_TEXT`: the longest weight text the fit tests assume (`100000.000` for gross and net, `999.999` for a stone cell).
2. Run `npm run test -w @goldsmith/web`.
3. Print one tag and measure it with a ruler: label width, each panel height, the barcode box, the text rows, the stone columns, the logo and the tail.

Fit tests in `TagPrintSheet.test.tsx` fail when something no longer fits, so run the web tests after editing `tag-config.ts`:
- Panels and tail: the panels are stacked with the neck the config gives, the tail lies beside the bottom panel and is centred as configured.
- Barcode: the box lies inside the top panel above the text rows; bars are at least 2 dots (0.25 mm) wide with 10 quiet modules; every current-format tag (`TAG-0526-0001`, `TAG-1226-9418`, `TAG-1299-9999`) encodes as 8 digits in Code 128 C and fits the box with its quiet zones; the longest code that fits is asserted (section 7). One test documents why the long `TAG-MMYY-NNNN` text is not encoded, and one that a tag with no digits-only form does not fit.
- Top panel: the widest `GW:` and `NW:` lines (`100000.000`) stay inside the panel, the rows lie under the barcode inside the panel, the logo lies inside the panel and below the net row, and the item code ends before the logo.
- Bottom panel: the widest cell (`999.999`) fits its column and the panel, every extra cell has its own place and fits it, and the rows, with the extras row, fit the panel height.

These tests estimate text width from Arial advance widths, not a browser, so a real print is still the proof. A stone weight of 1000 g or more does not fit its cell and is cut at the panel edge.

## 5. Pre-cut and continuous rolls

- Pre-cut or gap-sensed labels: `gapMm: 0`, driver paper size = the label.
- Continuous roll: `gapMm` = the spacing wanted between tags, driver paper size = width x (height + gapMm). The label is drawn at the top of each page.
- The page height is top panel + neck + bottom panel + `gapMm`. The neck is 0 today, so the panels touch at the fold.
- If labels drift down the roll, recalibrate the sensor first. Then change `gapMm` in 0.5 mm steps.
- Blank labels between tags mean the page is taller than the label. Check the driver paper size and `gapMm`.
- Text or barcode cut through at the edge means the page is shorter than the label, or the sensor is out of step.

## 5a. The tail strip

The tail is the tie that attaches the tag to the piece. It runs off the left edge of the bottom panel, outside both panels (about 27 mm long and 2 mm wide, centred on the 20 mm bottom panel, so its middle is 10 mm from the panel's bottom edge). All numbers are in `tail` in `tag-config.ts`.

- `enabled`: `false` (today) means the page is only as wide as the panels, 30 mm. `true` adds the tail length to the page width.
- `printed`: `true` draws a thin outline of the strip as part of the sticker. `false` reserves the space and leaves it blank (the default).
- `side`: `left` or `right`. With `left`, the panels start `lengthMm` from the label's left edge.
- `centreFromBottomMm`: the distance from the bottom edge of the bottom panel to the middle of the strip.

Whenever `enabled` is `true`, the page width includes the tail, printed or blank, so nothing is clipped. If the driver paper size is only the 30 mm panel, set `enabled: false` or make the driver paper 57 mm wide.

## 6. DPI and bar width

- The printer is 203 DPI (confirmed by the owner). One dot is 0.125 mm.
- The narrowest bar (module) must be a whole number of dots. `moduleDots` 2 at 203 DPI is 0.25 mm. The config uses 2 dots.
- Never go below 2 dots. Prefer 0.25 mm or wider for jewellery tags, which get scuffed.
- Keep a quiet zone of at least 10 modules (2.5 mm) on each side. The barcode box width in `tag-config.ts` includes the quiet zones.
- Bar height: at least 15 percent of the bar width. The 3 mm box is 15 percent of the 19.8 mm of bars, just enough. Do not make the box shorter.
- Set `barcode.dpi` and `barcode.moduleDots` to match the printer. The browser and driver round fractional dots, which spoils bar widths.
- The barcode width depends on the length of the encoded code (see section 7).

## 7. Barcode format and fit

What is encoded is set by `barcodeOf()` in `tag-config.ts`; what is printed as text is set by `itemCodeOf()`.

- A tag `TAG-MMYY-NNNN` is encoded as its digits only, `MMYYNNNN`, in Code 128 subset C (two digits per symbol). `TAG-0526-0001` is `05260001`. The printed text on the item-code row is the full `TAG-0526-0001`.
- 8 digits in Code 128 C are 79 modules, 19.8 mm of bars at 0.25 mm. With 10 quiet modules on each side that is 99 modules, 24.8 mm. The barcode box is 25 mm wide (it includes the quiet zones), starts 2.5 mm from the panel's left edge and ends 27.5 mm from it, inside the 30 mm panel. The 18 mm width read off the photo was the old tag's bars; the new box is wider so the quiet zones are kept.
- The full `TAG-0526-0001` is not encoded. In Code 128 B it is 13 characters, 178 modules, 44.5 mm with the quiet zones, wider than the 30 mm panel. A test documents this.
- An odd digit count (a counter past 9999, such as `TAG-1126-10000`, 9 digits) starts in subset B for the first digit and switches to C. It needs 101 modules, 30.3 mm with the quiet zones, and does not fit the box. Such a tag would be cut off, as below.
- A tag that is not in the `TAG-MMYY-NNNN` format (older `TAG-9404`, hand-typed) has no digits-only form. It is encoded in full in Code 128 B (35 + 11 per character modules): `TAG-9404` is 123 modules, 35.8 mm with the quiet zones, wider than the 25 mm box. The barcode is cut off at the box edge and will not scan, but the print is not stopped. Tag these pieces by hand or reprint with a short tag.

Longest code that fits the 25 mm box at 203 DPI, 2 dots (0.25 mm), with 10 quiet modules each side (99 modules, 79 for the code):

| Code 128 subset | Longest code that fits |
| --- | --- |
| B (any ASCII character) | 4 characters |
| C (digits only, two per symbol) | 8 digits |

`maxBarcodeLength` in `tag-config.ts` computes these numbers, and the fit test asserts them. The 8 digits leave 0.2 mm to spare in the 25 mm box, which is inside the +-1 mm of the photo measurement: confirm the box on a real print.

Scanning the digits: a scanner reads `05260001`. The stock-out scan box and `readPiece` turn 8 to 13 digits into `TAG-MMYY-NNNN` (`scannedTagNumber` in `@goldsmith/shared`), and the stock search finds the tag from the digits as well. The full `TAG-MMYY-NNNN`, typed or scanned, still works. A value that is not all digits is looked up as typed. Confirm the customer's scanner has Code 128 enabled, with subset C (every standard Code 128 scanner reads it).

## 8. Physical scan test

On-screen barcode rendering is not proof of scannability. Only a physical scan of a printed label is.

Checklist, with a real scanner:

- [ ] Print a sample such as `TAG-0526-0001`. The scanner returns the 8 digits `05260001` with no extra characters, and the stock-out scan box adds `TAG-0526-0001`.
- [ ] Scan the digits in the stock search box. It finds the same piece.
- [ ] Print a tag with no digits-only form (for example `TAG-9404`) and confirm the barcode is cut at its box (known; the print still goes ahead).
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
- [ ] Measure, against the config: the barcode box, the three top rows (3.6 mm pitch), the logo, the stone rows (3.1 mm pitch) and the right column (47 percent of the panel width). Lay it on the old tag: the rows, columns and barcode should line up.
- [ ] Legibility: the item code (2.8 mm type) and the stone cells (1.7 mm, about 4.8 pt) read clearly on the sticker.
- [ ] Die-cut alignment: each panel sits inside its die-cut shape with even margins, across a run of 20 labels.
- [ ] Zero style: zero weights read `.000` as on the old tag, or `0.000` if the owner changes it.
- [ ] Record the printer model, DPI, label size, roll type, driver version and Chrome version.

## 9. Logo, abbreviations and weights

Logo:

- Drop the logo file in `packages/web/public/` and set `logo.imagePath` to its URL, for example `'/logo.png'`. Never import it from `src/assets/images`.
- While `imagePath` is `null`, the label prints no logo, because the label stock already carries it. Nothing is printed either if the image fails to load.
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

Cells in the left and right columns always print, with zero as `.000`. Extra cells print only when the weight is not zero. They never wrap: each has a fixed place, first the free rows of the right column (rows 4 and 5), then one row under both columns (left, then right). LS, LSB, SS and Un wt all fit. The Un wt cell is the uncut weight, kept as its own Kundan-only line.
Kundan weight is a stone type like the others (name `Kundan weight`, grams, Kundan pieces only, last on the tag page's stone list). It is added up into the stone weight and taken off the gross, so it reduces the pure gold like pearls or stones do, and it counts in the parcel match. Run `npm run db:migrate` so existing shops get it. A stone type that no field names is not printed: add it to `stoneFields`.

Weights print with 3 decimals, rounded half up from the 4 stored. Zero prints `.000`.

## 10. Open points and what is not built

Open points to settle:
- The barcode: tags in the current format encode as 8 digits in Code 128 C and fit. A tag with no digits-only form (older `TAG-NNNN`, hand-typed) encodes in full in Code 128 B and does not fit the box (section 7). A counter past 9999 (9 digits) does not fit either
- The barcode box is 25 mm wide (measured bars were 18 mm) and leaves 0.2 mm to spare for 8 digits: check on a real print
- The item code text is 2.73 mm type, smaller than GW and NW, so the 13-character `TAG-MMYY-NNNN` ends before the pre-printed logo
- Whether Kundan weight is deducted from the gross like other stone weights (it is today)
- The panel sizes, the zero neck, the tail (27 x 2 mm, centred), the barcode box, the text rows, the stone columns and the logo are from a photo (about +-1 mm); confirm with a caliper. The top margin of the rows, the logo's margins and the stone font are working values
- Whether the tail is part of the printed sticker or blank, and whether the driver paper is 30 x 40 mm (57 mm wide with the tail)
- Stone cells print up to `999.999` g; heavier is cut at the panel edge
- `WS/AD:999.999` only just fits the right column at the 2.1 mm stone font; the old tag wraps WS/AD onto two lines
- The fourth extra cell (Un wt) prints into the logo space at the bottom right when the uncut weight is not zero
- The liner showing right of the right-hand label (`paper.edgeMm`, 0 until measured)
- The label stock
- The logo file
- `.000` or `0.000` for zero
- Whether dropping name, purity and HUID from the tag is right
- Wax and setting pcs are not printed (the old tag has no slot)
- Stone types outside `stoneFields` are not printed
- Kundan fields are not required to save
- The printer model (the DPI, 203, is confirmed)
- The scanner's barcode format (Code 128 with subset C)
- The roll type (pre-cut, gap-sensed, continuous, black mark)
Phase 2, not built:

- A `label_prints` table and API recording who printed what and when (EP-36-S8 AC3, EP-36-S9 AC1)
- Print history and reprint counts
- A device registry

EP-36-S10 (the parcel sheet from the match screen) is not part of this.
