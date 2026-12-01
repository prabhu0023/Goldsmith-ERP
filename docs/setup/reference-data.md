# Reference data and designs (EP-15)

What EP-15 builds: the five reference lists, the tag number counter, the tag number and HUID checks, the shared pickers and the design master. Stories S3 (owner list maintenance), S9 (inclusion rows) and S12 (audit of list changes) are not started (FU-056, FU-057, FU-058).

## Decisions this is built on

- **Tag number format (Q2):** `TAG-MMYY-NNNN`. MM and YY are the shop month and year in Asia/Kolkata (`shopDate`) when the number is handed out. NNNN is one shop counter that never resets: TAG-1126-9405 is followed by TAG-1226-9406. It is zero-padded to four digits and grows past 9999 (TAG-1126-10000). The 45 seeded `TAG-NNNN` tags stay as they are; the counter starts above the highest number of either form.
- **HUID (Q3):** unique across all pieces of the shop, and a piece may have no HUID. This is the existing partial unique index `pieces_shop_huid` (migration 0003). The rule (6 characters, A to Z and 0 to 9) is `HUID_RULE` in `@goldsmith/shared`, used by the client and the server; there is no `huid_rule` table yet (FU-060).
- **Design master (G3):** a design is a record that owner or staff create by hand; pieces are pointed at it by hand, and name + style is only used to find a design to suggest (`listDesigns`). Only the owner renames, changes or retires a design. "Asked for" counts the lead items that point at the design (picked, not matched by name).
- **D9:** weights are typed by hand. No design, category or style fills in a weight (BR-15-1); a design has no weight field.
- **Specialties** are their own list, seeded with the same seven words as styles.

## Ids

A list entry crosses the API by its per-shop code, never its uuid or its words (EP-15-S4 AC5): `CAT-001` (categories), `STY-001` (styles), `PUR-001` (purities), `INC-001` (inclusion types), `SPC-001` (specialties) and `DS-001` (designs). The contract fields `categoryCode`, `styleCode`, `purityCode`, `inclusionTypeCode`, `specialtyCode` and `designCode` refuse anything else as `validation`.

## Operations

| Operation | Kind | Roles | Input → result | Audit |
| --- | --- | --- | --- | --- |
| `listReference` | read | everyone; a karigar gets only the entries on own order copies and own specialties, and no inclusion types | `{ list, includeRetired? }` → `{ ok, entries: [{ id, name, status, sortOrder, version, label?, fineness?, unit? }] }`, active entries in `sort_order, code` order | none |
| `reserveTagNumber` | command | staff, owner | `{}` → `{ ok, tagNo }` | exempt: moves the counter only (`AUDIT_EXEMPT_OPERATIONS`) |
| `checkHuid` | read | staff, owner | `{ huid, tagNo? }` → `{ ok, huid }` (null when empty) | none |
| `createDesign` | create | staff, owner | `{ name, categoryId, styleId, makerKarigarId?, imageFileIds? }` → `{ ok, id }` | `design_added` |
| `updateDesign` | command | owner ("Only the owner can change a design.") | `{ designId, version, name?, categoryId?, styleId?, makerKarigarId? (null removes), imageFileIds?, status? }` | `design_edited`, or `design_retired` |
| `setPieceDesign` | command | staff, owner | `{ tagNo, designId \| null, version }` (the piece version) | `piece_design_set` |
| `readDesign` | read | staff, owner | `{ designId }` → `{ ok, design }` | none |
| `listDesigns` | list | staff, owner | `{ cursor?, pageSize?, name?, styleId?, status? }`, by code | none |
| `countSoldOutDesigns` | read | staff, owner | `{}` → `{ ok, count }` of active sold-out designs | none |

A design read carries `inStock`, `billed`, `askedCount`, `firstAskedAt` (the earliest lead arrival of those items, for "since July") and `soldOut`. A design is sold out when at least one of its pieces has been in stock (`in_stock_at` set, or in stock or billed now) and none is `in_stock`; a design with no pieces is not sold out. Nothing is stored for it.

Sentences:

- "Pick a <noun> from the list." (unknown code), "<name> is no longer on the <noun> list." (retired entry on a new value), "Pick a style from the list before this item is made." (lead item routed to make without a style entry).
- "Give the piece a tag number.", "<tag> is already used on another piece.".
- "A HUID is 6 letters and digits, like 9X82K1.", "<huid> is already on <tag>.".
- "Give the design a name.", "Say which karigar it came from." (unknown maker), "<design> is retired. Pick another design." (`rule_refused`).

These are proposed wordings for owner review (FU-063).

## Calling the checks from EP-19 and EP-21

`createOrderCopyAndJob` (EP-19) calls `assertActiveReferences` for its purity, style and category. The manifest row and tag save of EP-21 do not exist yet. They call these inside their own operation transaction, before they write:

- `assertActiveReferences(tx, shop, { categoryId?, styleId?, purityId?, inclusionTypeId? }, existing?)` in `packages/api/src/reference/reference-store.ts` returns the entry uuids keyed like the input. `existing` holds the record's current uuids, so a retired entry the record (or its manifest row) already holds stays valid. Each entry is locked `for share`. `resolveReference(tx, shop, list, code, { field, existingId })` does one entry.
- `assertStyleForMake(styleId)` refuses routing a lead item to make while it has no style entry (EP-28).
- `assertTagNumberFree(tx, shop, raw, exceptPieceId?)` in `tag-checks.ts` trims and upper-cases the tag and refuses an empty one or one on any piece in any status. Wrap the insert or update in `withTagUniqueViolations(tag, fn)` so a simultaneous save that the index refuses gets the same sentence.
- `assertHuidFree(tx, shop, raw, exceptTagNo?)` checks the format and the other pieces; wrap the write in `withHuidUniqueViolations(tx, shop, huid, fn)`, which uses a savepoint so it can name the piece that holds the HUID.
- The `parcel-tag` form calls `reserveTagNumber` for the suggested number and `checkHuidFormat` (shared) when the HUID field is left; the save repeats both checks.

## Web

`packages/web/src/components/reference/ReferencePicker.tsx`: `ReferencePicker` and the `CategoryPicker`, `StylePicker`, `PurityPicker` and `InclusionTypePicker` wrappers. Each reads `listReference` with `includeRetired: true` through the EP-08 cache (`referenceQuery(list)`), offers the active entries in server order, labels purities "22K (916)", sends the entry code, shows a retired current value as "<name> (retired)" and offers no other retired entry. `limitTo` narrows the offer to a manifest's kinds with "· N of these still to tag". `SpecialtyChips` on `karigar-new` and the karigar edit drawer read the specialty list. `order-copy` (EP-19) uses `PurityPicker`, `StylePicker` and `CategoryPicker`. The pickers are not yet on `parcel-arrival`, `parcel-tag` or `lead-create` (EP-21, EP-28).

## Seed

`npm run db:seed` fills the lists from the prototype: purities 24K (999), 22K (916), 18K (750), 14K (585); styles and specialties Chettinad, Temple, Kundan, Polki, Antique, Jadau, Meenakari; inclusion types stones (ct), kemp, lac and pearls (g, dev only); categories from the distinct piece and manifest kinds. Seeded text is matched by trimmed, case-insensitive name and fills `category_id`, `style_id`, `purity_id` on pieces, `category_id` on manifest rows, `purity_id` on order copies and `specialty_id` on karigar specialties. Values on no prototype list (for example the style "Nakshi") are added and named in one line: `Reference entries added from seed data: …`. The seed has no designs (FU-065).

## Acceptance map

| Story | Tests |
| --- | --- |
| S1 | `packages/api/test/db/reference-schema.test.ts` (AC1 to AC5), `packages/api/test/reference/list-reference.test.ts` (AC6) |
| S2 | `packages/api/test/db/seed.test.ts` ("EP-15-S2 AC1" to "AC5"; AC6 by the existing second-run and production refusals) |
| S4 | `packages/api/test/reference/reference-checks.test.ts` ("S4"), `packages/shared/test/reference-rules.test.ts` (AC5) |
| S5 | `packages/web/src/components/reference/reference-pickers.test.tsx` |
| S6 | `packages/api/test/reference/reserve-tag-number.test.ts`, `packages/shared/test/reference-rules.test.ts` (format) |
| S7 | `packages/api/test/reference/reference-checks.test.ts` ("S7"), `reference-schema.test.ts` (index) |
| S8 | `packages/api/test/reference/reference-checks.test.ts` ("S8"), `packages/shared/test/reference-rules.test.ts` (rule) |
| S10 | `packages/api/test/designs/design-master.test.ts` |
| S11 | `packages/api/test/designs/sold-out.test.ts` |
