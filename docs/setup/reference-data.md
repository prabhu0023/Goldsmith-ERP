# Reference data and designs (EP-15)

What EP-15 builds: the five reference lists and the owner's maintenance of them, the tag number counter, the tag number and HUID checks, the shared pickers, the piece inclusion rows and the design master. Every story is built except that nothing yet calls the inclusion rows (FU-EP15-02) and that the tag and HUID checks wait for the EP-21 tag save (FU-071).

## Decisions this is built on

- **Tag number format (Q2):** `TAG-MMYY-NNNN`. MM and YY are the shop month and year in Asia/Kolkata (`shopDate`) when the number is handed out. NNNN is one shop counter that never resets: TAG-1126-9405 is followed by TAG-1226-9406. It is zero-padded to four digits and grows past 9999 (TAG-1126-10000). The 45 seeded `TAG-NNNN` tags stay as they are; the counter starts above the highest number of either form.
- **HUID (Q3):** unique across all pieces of the shop, and a piece may have no HUID. This is the existing partial unique index `pieces_shop_huid` (migration 0003). The rule (6 characters, A to Z and 0 to 9) is `HUID_RULE` in `@goldsmith/shared`, used by the client and the server; there is no `huid_rule` table yet (FU-065).
- **Design master (G3):** a design is a record that owner or staff create by hand; pieces are pointed at it by hand, and name + style is only used to find a design to suggest (`listDesigns`). Only the owner renames, changes or retires a design. "Asked for" counts the lead items that point at the design (picked, not matched by name).
- **D9:** weights are typed by hand. No design, category or style fills in a weight (BR-15-1); a design has no weight field.
- **Specialties** are their own list, seeded with the same seven words as styles. A karigar's specialty must be an active entry (FU-028 closed): `onboardKarigar` and `updateKarigarDetails` match the typed name ignoring case, store the list's spelling and keep `specialty_id`.
- **Carats (EP-15-S9):** how carats become grams is an open question, so the server converts nothing. A `ct` inclusion is stored with the carat figure the karigar wrote (thousandths of a carat) beside the gram figure typed with it (units of 0.0001 g); the match gate reads grams only.

## Ids

A list entry crosses the API by its per-shop code, never its uuid or its words (EP-15-S4 AC5): `CAT-001` (categories), `STY-001` (styles), `PUR-001` (purities), `INC-001` (inclusion types), `SPC-001` (specialties) and `DS-001` (designs). The contract fields `categoryCode`, `styleCode`, `purityCode`, `inclusionTypeCode`, `specialtyCode` and `designCode` refuse anything else as `validation`.

## Operations

| Operation | Kind | Roles | Input → result | Audit |
| --- | --- | --- | --- | --- |
| `listReference` | read | everyone; a karigar gets only the entries on own order copies and own specialties, and no inclusion types | `{ list, includeRetired? }` → `{ ok, entries: [{ id, name, status, sortOrder, version, label?, fineness?, unit? }] }`, active entries in `sort_order, code` order | none |
| `createReferenceEntry` | create | owner ("Only the owner can change the lists.") | `{ list, name, fineness? (purities), unit? (inclusionTypes: `g` or `ct`) }` → `{ ok, id }`, the new code. Active, last in the list; name trimmed, 1 to 60 characters, unique in the list ignoring case, retired entries included. A purity's name is its label. A deduplicated create by `Idempotency-Key`. | `reference_entry_added` |
| `updateReferenceEntry` | command | owner | `{ list, entryId, version, name?, status?, position? }` → `{ ok }`. `position` (1 is first, among every entry) moves the entry and rewrites the places 1 to N. Fineness and unit cannot change after the entry is added. Saving what is stored writes no entry and keeps the version. | `reference_entry_renamed`, `reference_entry_retired` or `reference_entry_reactivated`, `reference_entry_reordered` (one per kind of change in the call) |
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
- Owner lists: "Give the category a name.", "<name> is already on the <noun> list.", "Give the fineness in parts per thousand, a whole number from 1 to 999.", "Say whether it is weighed in grams (g) or carats (ct).", "Pick a place from 1 to <count>.", "Only the owner can change the lists.".
- Inclusions: "Say what the inclusion is.", "Give the carats for <label>; <type> are weighed in carats.", "<label> is weighed in grams; leave the carats empty.".
- "Give the piece a tag number.", "<tag> is already used on another piece.".
- "A HUID is 6 letters and digits, like 9X82K1.", "<huid> is already on <tag>.".
- "Give the design a name.", "Say which karigar it came from." (unknown maker), "<design> is retired. Pick another design." (`rule_refused`).

These are proposed wordings for owner review (FU-068, FU-EP15-01).

## Owner list maintenance and audit (S3, S12)
Both operations take the list's advisory lock (`pg_advisory_xact_lock` on shop and list) first, so two owners adding or moving at once wait for each other and the list always holds each place once. Every entry is written in the operation's transaction with its audit entry: kind `reference_entry_*`, entity type `reference_list`, entity id and reference the entry's code (`CAT-007`), before and after as the changed fields only (an add keeps `list`, `name`, `status` and, for a purity or an inclusion type, `fineness` or `unit`). The security log filter "Lists and designs" (`group: 'reference'`) shows these and the design kinds, newest first, to the owner only. The tag format and HUID rule kinds are not declared yet (FU-EP15-03).
A rename keeps the entry's id, so pieces, manifest rows and order copies show the new words on their next read; a retired entry stays on existing records and is not offered. Renaming a specialty also renames the name held on each karigar.
## Piece inclusions (S9)
`packages/api/src/reference/piece-inclusions.ts`: `replacePieceInclusions(tx, shop, pieceId, rows)` and `readPieceInclusions(client, pieceId)`. The tag save of EP-21 calls the first inside its own transaction (rows are parsed by `inclusionRowInput` in `@goldsmith/shared`: the gram figure by `weightG`, the carat figure by `caratsField`, never rounded); nothing calls them yet (FU-EP15-02). The inclusion type must be an active entry or one the piece already holds. A `ct` type needs the carat figure and a `g` type refuses one. Rows keep their position order. `formatInclusion` shows "Emerald 3.100 cts · 0.6200 g" or "Lac and foil 1.1500 g".
## Calling the checks from EP-19 and EP-21

`createOrderCopyAndJob` (EP-19) calls `assertActiveReferences` for its purity, style and category. The manifest row and tag save of EP-21 do not exist yet. They call these inside their own operation transaction, before they write:

- `assertActiveReferences(tx, shop, { categoryId?, styleId?, purityId?, inclusionTypeId? }, existing?)` in `packages/api/src/reference/reference-store.ts` returns the entry uuids keyed like the input. `existing` holds the record's current uuids, so a retired entry the record (or its manifest row) already holds stays valid. Each entry is locked `for share`. `resolveReference(tx, shop, list, code, { field, existingId })` does one entry.
- `assertStyleForMake(styleId)` refuses routing a lead item to make while it has no style entry (EP-28).
- `assertTagNumberFree(tx, shop, raw, exceptPieceId?)` in `tag-checks.ts` trims and upper-cases the tag and refuses an empty one or one on any piece in any status. Wrap the insert or update in `withTagUniqueViolations(tag, fn)` so a simultaneous save that the index refuses gets the same sentence.
- `assertHuidFree(tx, shop, raw, exceptTagNo?)` checks the format and the other pieces; wrap the write in `withHuidUniqueViolations(tx, shop, huid, fn)`, which uses a savepoint so it can name the piece that holds the HUID.
- The `parcel-tag` form calls `reserveTagNumber` for the suggested number and `checkHuidFormat` (shared) when the HUID field is left; the save repeats both checks.

## Web

`packages/web/src/components/reference/ReferencePicker.tsx`: `ReferencePicker` and the `CategoryPicker`, `StylePicker`, `PurityPicker` and `InclusionTypePicker` wrappers. Each reads `listReference` with `includeRetired: true` through the EP-08 cache (`referenceQuery(list)`), offers the active entries in server order, labels purities "22K (916)", sends the entry code, shows a retired current value as "<name> (retired)" and offers no other retired entry. `listed` puts a manifest's kinds first, under their own group, with "· N of these still to tag", and every other active entry after them under a second group (EP-21-S16). `ReferenceLists` (`ReferenceLists.tsx`, shown to the owner under Shop settings) adds, renames, moves, retires and reactivates entries through the two operations and reads the same cached list the pickers read. `SpecialtyChips` on `karigar-new` and the karigar edit drawer read the specialty list. `order-copy` (EP-19) uses `PurityPicker`, `StylePicker` and `CategoryPicker`. The pickers are not yet on `parcel-arrival`, `parcel-tag` or `lead-create` (EP-21, EP-28).

## Seed

`npm run db:seed` fills the lists from the prototype: purities 24K (999), 22K (916), 18K (750), 14K (585); styles and specialties Chettinad, Temple, Kundan, Polki, Antique, Jadau, Meenakari; inclusion types stones (ct), kemp, lac and pearls (g, dev only); categories from the distinct piece and manifest kinds. Seeded text is matched by trimmed, case-insensitive name and fills `category_id`, `style_id`, `purity_id` on pieces, `category_id` on manifest rows, `purity_id` on order copies and `specialty_id` on karigar specialties. Values on no prototype list (for example the style "Nakshi") are added and named in one line: `Reference entries added from seed data: …`. The seed has no designs (FU-070).

Migration `20261225T1711_customer_terms.sql` (touch estimates) adds the eight categories touch estimates are priced by, plus E.F and Cash, to every shop that exists when it runs: Light weight semi Nakas, Light weight semi Nakas with casting, Semi Nakas, Semi Nakas Special, Semi Nakas With EF, Chettinad, Nakas, Deep Nakas, E.F, Cash. It is a flat list (no sub-types). A name the shop already has (trimmed, case ignored, any status) is skipped, so a shop that got the five defaults from `20261212T0904` gains only Light weight semi Nakas, Light weight semi Nakas with casting, Semi Nakas Special, Semi Nakas With EF and Deep Nakas. The new ones are appended after the shop's own entries with the next `CAT-nnn` codes and the `CAT` counter is moved up; nothing is removed, renamed or re-sorted, and running the step again adds nothing. It adds no purities, stone types, styles or set types: an estimate needs each piece's purity (its touch comes from the purity's fineness) and a rate for each stone type used, so a shop with none of those lists enters them in Shop settings first. A fresh dev database (`db:seed`) gets the five defaults first, then the five of these that are missing (`CAT-006` to `CAT-010`); no seeded piece is filed under them. Test: `packages/api/test/db/customer-terms-migration.test.ts`.
A shop seeded before the lists existed has empty lists, and `db:seed` refuses a database that already has a shop. Migration `20261205T1307_ep15_backfill_reference_lists.sql` fills, for each shop and only for a list with no entries, the four purities, the seven styles and specialties (plus any other style on a piece or specialty on a karigar) and the categories from piece and manifest kinds. It points order copy purity, manifest row kind and karigar specialty at their entry; pieces and lead items are not pointed. It adds no inclusion types. Test: `packages/api/test/db/reference-backfill.test.ts`.

## Acceptance map

| Story | Tests |
| --- | --- |
| S1 | `packages/api/test/db/reference-schema.test.ts` (AC1 to AC5), `packages/api/test/reference/list-reference.test.ts` (AC6) |
| S2 | `packages/api/test/db/seed.test.ts` ("EP-15-S2 AC1" to "AC5"; AC6 by the existing second-run and production refusals) |
| S3 | `packages/api/test/reference/list-admin.test.ts` (AC1 to AC7), `packages/shared/test/permissions.test.ts`, `packages/web/src/components/reference/reference-admin.test.tsx` |
| S4 | `packages/api/test/reference/reference-checks.test.ts` ("S4"), `packages/shared/test/reference-rules.test.ts` (AC5) |
| S5 | `packages/web/src/components/reference/reference-pickers.test.tsx` |
| S6 | `packages/api/test/reference/reserve-tag-number.test.ts`, `packages/shared/test/reference-rules.test.ts` (format) |
| S7 | `packages/api/test/reference/reference-checks.test.ts` ("S7"), `reference-schema.test.ts` (index) |
| S8 | `packages/api/test/reference/reference-checks.test.ts` ("S8"), `packages/shared/test/reference-rules.test.ts` (rule) |
| S9 | `packages/api/test/reference/piece-inclusions.test.ts` (AC1 to AC5), `packages/shared/test/reference-rules.test.ts` (carat figures) |
| S10 | `packages/api/test/designs/design-master.test.ts` |
| S11 | `packages/api/test/designs/sold-out.test.ts` |
| S12 | `packages/api/test/reference/list-admin.test.ts` (AC1 to AC6), `packages/shared/test/audit-log.test.ts`, `packages/api/test/audit/every-operation-audits.test.ts` |
| EP-16-S1 AC3, S3 (FU-028) | `packages/api/test/karigars/specialty-list.test.ts` |
