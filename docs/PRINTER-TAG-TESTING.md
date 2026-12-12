# Printing tags: Windows and TVS testing guide

How to set up and test tag printing on a Windows PC with a TVS label printer. The print code is in `packages/web/src/components/stock/print/`. Every size lives in `tag-config.ts`.

## 1. What this does and does not do

- It calls the browser's `window.print()`. The person picks the printer in the print dialog.
- There is no connector, no USB access, no TSPL or other printer language, no silent printing and no printer discovery.
- The label shows the name, purity, HUID, gross, net and stone weights, the stone count and size when entered, a barcode and the tag number. It has no price.
- Chrome on Windows is the supported target. Other browsers (Firefox, Safari, Edge on other systems) are untested.
- Printing changes no stock status. It calls no action on the server. Reprinting is always allowed.
- The app can only say "Sent to the print dialog". It cannot tell whether a label came out, so it never says so. Check the tag in your hand.
- The tag size in `tag-config.ts` (56 mm x 25 mm, 203 DPI) is a placeholder. The real tag size is still unconfirmed. Confirm the label size, printer and DPI before relying on a print.

Where the buttons are:

- Stock, open a piece: **Print tag** (owner and staff, any piece status).
- Stock list: tick cards, then **Print Selected Tags**. One print dialog covers all ticked cards, in the order they were ticked.
- Parcel tagging, a saved piece: **Print label**. It prints the saved tag, so save first if you changed anything.

## 2. Windows setup

1. Install the TVS printer driver supplied for the model.
2. Open Printers and scanners, choose the printer, then Printing preferences.
3. Create a user-defined paper size equal to the label: width x height. For a continuous roll use the label plus the gap, which is width x (height + gapMm).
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

1. Edit only `packages/web/src/components/stock/print/tag-config.ts`. The fields are `widthMm`, `heightMm`, `gapMm`, `marginMm`, `fontMm`, and `barcode.heightMm`, `barcode.dpi`, `barcode.moduleDots`, `barcode.quietModules`.
2. Run `npm run test -w @goldsmith/web`.
3. Print one tag and measure it with a ruler: label width, label height, barcode height and margins.

Real tag numbers look like `TAG-MMYY-NNNN` (13 characters). With the placeholder values (56 mm label, 52 mm printable, 2-dot bars at 203 DPI) the barcode and its quiet zones need about 49.6 mm, so a real tag fits with its full quiet zones. A narrower label, a higher `moduleDots` or a longer tag number can break this. A test in `TagPrintSheet.test.tsx` fails when a 13-character tag no longer fits, so run the web tests after editing `tag-config.ts`. The real tag size is still unconfirmed.

## 5. Pre-cut and continuous rolls

- Pre-cut or gap-sensed labels: `gapMm: 0`, driver paper size = the label.
- Continuous roll: `gapMm` = the spacing wanted between tags, driver paper size = width x (height + gapMm). The label is drawn at the top of each page.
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

## 7. Barcode format

The barcode is Code 128, subset B, and encodes the exact tag number. Confirm the customer's scanner has Code 128 enabled. The scanner's configured format is an open point.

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
- [ ] Record the printer model, DPI, label size, roll type, driver version and Chrome version.

## 9. Open points and what is not built

Open points to settle:

- The actual tag size
- The printer model
- The printer DPI
- The scanner's barcode format
- The roll type (pre-cut, gap-sensed, continuous, black mark)

Phase 2, not built:

- A `label_prints` table and API recording who printed what and when (EP-36-S8 AC3, EP-36-S9 AC1)
- Print history and reprint counts
- A device registry

EP-36-S10 (the parcel sheet from the match screen) is not part of this.
