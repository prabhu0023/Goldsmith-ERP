# Open questions register

One register of every open question found in the repository, answered and unanswered, de-duplicated. Built from a scan of all files matching "open question" (case-insensitive, excluding `node_modules`, `.git`, `.worktrees`, `dist` and `docs.backup-2026-11-13`), plus a read of `docs/followups.md`, `docs/decisions/*`, `docs/setup/*`, `docs/ux/*`, `docs/PRODUCTION-SCOPE.md`, `docs/epics/README.md` and the `.agents/tasks` plans for questions phrased differently (D-, A-, G- and Q-series, "Decision needed", "owner to decide", provisional values).

## How to read this

- **Answered** means a decision record, an owner or user answer in a task plan, or a recorded decision in a setup document settles it. The entry names the answer, who gave it and where it is written.
- **Unanswered** means no such record exists. Where the build had to pick a value (for example a 5 minute replay window), the entry says so; a built default is not an answer.
- When the evidence was unclear, the entry is marked Unanswered, or Answered with a caveat in its Note.
- Many epic and story files still list a question as open after it was answered elsewhere. Each such entry notes the stale sources. The register does not change those files.
- A question that appears in an epic section 17 and again in the matching stories file ("Open questions affecting these stories" is a copy) is one entry listing both. Inline "Open question:" notes inside story bodies are listed as story IDs.
- Entry IDs are `OQ-<area>-<nn>`. Area `X` holds cross-cutting decisions and gaps (D, A, Q, G series) that many epics repeat.

## Summary

| Area | Answered | Unanswered | Total |
| --- | ---: | ---: | ---: |
| [Cross-cutting decisions and gaps (D, A, Q and G series)](#x) | 34 | 27 | 61 |
| [Product scope and UX documents (SCOPE-ANALYSIS, UX-REDESIGN-SPEC, UX-DESIGN)](#s) | 8 | 6 | 14 |
| [EP-01 Repository environments and ci](#ep01) | 2 | 3 | 5 |
| [EP-02 Database and data model](#ep02) | 4 | 0 | 4 |
| [EP-03 Api foundation](#ep03) | 1 | 2 | 3 |
| [EP-04 Authentication](#ep04) | 1 | 3 | 4 |
| [EP-05 Users roles and permissions](#ep05) | 1 | 2 | 3 |
| [EP-06 Audit log](#ep06) | 0 | 6 | 6 |
| [EP-07 Live channel](#ep07) | 0 | 2 | 2 |
| [EP-08 Front end production foundation](#ep08) | 0 | 2 | 2 |
| [EP-09 File storage](#ep09) | 0 | 3 | 3 |
| [EP-10 Background jobs](#ep10) | 0 | 3 | 3 |
| [EP-11 Notifications engine](#ep11) | 3 | 2 | 5 |
| [EP-12 Whatsapp integration](#ep12) | 0 | 4 | 4 |
| [EP-13 Shop settings](#ep13) | 2 | 2 | 4 |
| [EP-14 Scale registry](#ep14) | 0 | 5 | 5 |
| [EP-15 Reference data](#ep15) | 4 | 4 | 8 |
| [EP-16 Karigar master](#ep16) | 1 | 2 | 3 |
| [EP-17 Customer master](#ep17) | 0 | 4 | 4 |
| [EP-18 Metal pool ledger](#ep18) | 0 | 3 | 3 |
| [EP-19 Order copy and karigar jobs](#ep19) | 1 | 1 | 2 |
| [EP-20 Karigar portal pwa](#ep20) | 2 | 0 | 2 |
| [EP-21 Parcel intake and tagging](#ep21) | 2 | 1 | 3 |
| [EP-22 Stock and piece lifecycle](#ep22) | 0 | 1 | 1 |
| [EP-23 Exact match gate and owner clearance](#ep23) | 1 | 1 | 2 |
| [EP-24 Stop the line](#ep24) | 1 | 4 | 5 |
| [EP-25 Edit proposals](#ep25) | 1 | 3 | 4 |
| [EP-26 Stock out](#ep26) | 0 | 2 | 2 |
| [EP-27 Scrap](#ep27) | 0 | 4 | 4 |
| [EP-28 Leads manual intake and inbox](#ep28) | 2 | 0 | 2 |
| [EP-29 Leads automatic po intake](#ep29) | 0 | 6 | 6 |
| [EP-30 Lead conversion](#ep30) | 2 | 2 | 4 |
| [EP-31 Staff today home](#ep31) | 0 | 3 | 3 |
| [EP-32 Owner decisions home](#ep32) | 0 | 1 | 1 |
| [EP-33 Wishes](#ep33) | 0 | 3 | 3 |
| [EP-34 Broadcast and catalogue share](#ep34) | 0 | 2 | 2 |
| [EP-35 Reports](#ep35) | 0 | 5 | 5 |
| [EP-36 Scale and printer hardware](#ep36) | 0 | 7 | 7 |
| [EP-37 Observability](#ep37) | 6 | 0 | 6 |
| [EP-38 Backup and recovery](#ep38) | 0 | 6 | 6 |
| [EP-39 Security and data protection](#ep39) | 2 | 5 | 7 |
| [EP-40 Automated testing](#ep40) | 0 | 2 | 2 |
| [EP-41 Launch and data migration](#ep41) | 0 | 5 | 5 |
| [EP-42 Pricing](#ep42) | 0 | 8 | 8 |
| [EP-43 Staff gamification](#ep43) | 0 | 7 | 7 |
| [EP-44 Localisation](#ep44) | 0 | 6 | 6 |
| [EP-45 Shop setup wizard](#ep45) | 0 | 5 | 5 |
| [EP-46 On approval](#ep46) | 0 | 11 | 11 |
| **Total** | **81** | **186** | **267** |

## Unanswered index

| ID | Question | Area |
| --- | --- | --- |
| [OQ-X-10](#oq-x-10) | Which Gmail account type and from address does production use (personal Gmail sends about 500 mails a day, Google Workspace about 2,000)? | X |
| [OQ-X-14](#oq-x-14) | Was the location ID rule ("Main shop" location on pieces, parcels, trays, pool entries and scales) an owner decision? | X |
| [OQ-X-17](#oq-x-17) | D8 (templates): which WhatsApp templates are approved, what is the approval lead time, does edited text need new approval, and what does the provider… | X |
| [OQ-X-20](#oq-x-20) | Does staging have to run in the same India region as production? | X |
| [OQ-X-23](#oq-x-23) | A4: does a piece stay sellable while an edit proposal is open, or does it need a seventh state ("frozen pending edit")? | X |
| [OQ-X-24](#oq-x-24) | A5: is it confirmed that melting always needs the owner and staff can only request it? | X |
| [OQ-X-27](#oq-x-27) | G23: is a settlement loss above the karigar's allowance booked against the karigar's account, who sees the flag, and does it change the scorecard? | X |
| [OQ-X-28](#oq-x-28) | Q5c: what are the largest and smallest parcels the shop receives? | X |
| [OQ-X-29](#oq-x-29) | Q5d: for a gap above 0 and within the ceiling (the last-digit case), release and log, or treat as a mismatch? | X |
| [OQ-X-30](#oq-x-30) | App. B sub-question 1: does the metal pool already exist in the owner's books, and what is the opening balance? | X |
| [OQ-X-31](#oq-x-31) | App. B sub-question 2: when a piece is scrapped, is its stone weight recovered and tracked, or written off? | X |
| [OQ-X-32](#oq-x-32) | App. B sub-question 3: is scrap ever sold outward to a refiner, or only reused in-house? | X |
| [OQ-X-33](#oq-x-33) | Q10: is a sale credited to one staff member, or can it be split between two? Should staff ids be kept on sales for attribution? | X |
| [OQ-X-34](#oq-x-34) | G4: how is the karigar rating computed, over what period are loss % and days late measured (sum or average), and which staff or karigar sees any of… | X |
| [OQ-X-37](#oq-x-37) | G7: when a lead's phone matches a customer but the name differs, which wins and who confirms the match? | X |
| [OQ-X-38](#oq-x-38) | G9: should a public catalogue link exist (signed out), how long does it last, and what may it show (photos, prices)? | X |
| [OQ-X-40](#oq-x-40) | G11: which list of prototype assertions is authoritative (88 in PRODUCTION-SCOPE, 72 in review.md)? | X |
| [OQ-X-45](#oq-x-45) | G15: is a per-tray stop and partial release in scope, and how are trays linked to pieces? | X |
| [OQ-X-47](#oq-x-47) | G17: is broadcast scheduling in scope, and are delivered, opened and replied counts tracked per recipient (and stored in EP-12 or EP-34)? | X |
| [OQ-X-49](#oq-x-49) | G19: which customer groups exist, and are they a fixed list or a reference list (VIP Bridal, High net worth, Regular, Wholesale versus Festive… | X |
| [OQ-X-50](#oq-x-50) | G20: who is "Priya (Manager)" when only three roles exist, how many sender numbers are there, and is a sender identity tied to a user? | X |
| [OQ-X-51](#oq-x-51) | G21: who owns the notification centre screen and its route id, and is the owner's Decisions page that centre? | X |
| [OQ-X-52](#oq-x-52) | G22: how does a DPDP deletion request apply to append-only audit entries that already hold a customer's name or phone? | X |
| [OQ-X-53](#oq-x-53) | G24: is EP-35 Reports part of the EP-41 launch ("All above") or delivered after launch as M8? | X |
| [OQ-X-54](#oq-x-54) | G24: does "EP-03 onwards" for EP-40 include EP-41 to EP-43? | X |
| [OQ-X-57](#oq-x-57) | G26: are the other proposed events ("Parcel released into stock", "Problem raised", "Problem cleared", "Scrap requested", "Piece scrapped", "Job… | X |
| [OQ-X-61](#oq-x-61) | UX-SPEC §7 Q5: may the owner approve an edit-code request by replying on WhatsApp instead of opening the app? | X |
| [OQ-S-07](#oq-s-07) | SCOPE-ANALYSIS Q9: do the "two major points of contact under the owner" mean two contacts per customer household, or two sender identities? | S |
| [OQ-S-10](#oq-s-10) | UX-REDESIGN-SPEC §7 Q1: does the 22K gold rate come from a feed, or does a manager set it each morning? | S |
| [OQ-S-11](#oq-s-11) | UX-DESIGN §12.2 Q-06: does the karigar phone get a push notification, or only the live list? | S |
| [OQ-S-12](#oq-s-12) | UX-DESIGN §12.2 Q-09: does the owner want report and audit views on a phone at all? | S |
| [OQ-S-13](#oq-s-13) | UX-DESIGN §12.2 Q-10: when a parcel has no job (EP-21-S4), who is named as the maker: a karigar picked by staff, or "walk-in"? | S |
| [OQ-S-14](#oq-s-14) | UX-DESIGN §12.2 Q-07: what label size and layout does the printer use? | S |
| [OQ-EP01-02](#oq-ep01-02) | Which deploy targets (compute service for the API, staging, production) are used? | 01 |
| [OQ-EP01-03](#oq-ep01-03) | Is AI Studio hosting kept for any environment, or replaced everywhere? | 01 |
| [OQ-EP01-05](#oq-ep01-05) | Does a preview deploy per branch help the team, or is staging enough? | 01 |
| [OQ-EP03-02](#oq-ep03-02) | How is the API versioned beyond the version string, and how does an old browser tab learn the contract changed (is it forced to reload)? | 03 |
| [OQ-EP03-03](#oq-ep03-03) | How long are idempotency keys kept? | 03 |
| [OQ-EP04-01](#oq-ep04-01) | How long does a session last, and does it differ for the shop device, the owner and karigar phones? | 04 |
| [OQ-EP04-02](#oq-ep04-02) | Does a successful password reset also clear an active lockout? | 04 |
| [OQ-EP04-03](#oq-ep04-03) | What happens when the owner loses access to both phone and email: who can recover the owner account? | 04 |
| [OQ-EP05-01](#oq-ep05-01) | How is ownership handed over if the owner changes? | 05 |
| [OQ-EP05-03](#oq-ep05-03) | Do existing sessions survive a phone or email change? | 05 |
| [OQ-EP06-01](#oq-ep06-01) | How long are audit entries kept? | 06 |
| [OQ-EP06-02](#oq-ep06-02) | Are reads of the audit log themselves audited? | 06 |
| [OQ-EP06-03](#oq-ep06-03) | Can the owner export the audit log, and in what format? | 06 |
| [OQ-EP06-04](#oq-ep06-04) | Is tamper evidence (a hash chain) required, or are storage permissions enough? | 06 |
| [OQ-EP06-05](#oq-ep06-05) | Which new action kinds are named for the transitions not audited today? | 06 |
| [OQ-EP06-06](#oq-ep06-06) | Does EP-06-S2's "one audit entry per operation" mean exactly one (some operations also write `activation_link_sent` or `sessions_ended`)? | 06 |
| [OQ-EP07-01](#oq-ep07-01) | What does presence mean: "has the parcel open", or "is tagging an item now"? | 07 |
| [OQ-EP07-02](#oq-ep07-02) | How long is the live replay buffer kept before a client must refetch everything? | 07 |
| [OQ-EP08-01](#oq-ep08-01) | How long may cached data be shown while reconnecting before the screen hides it? | 08 |
| [OQ-EP08-02](#oq-ep08-02) | After how long without a response does a loading state turn into a read error? | 08 |
| [OQ-EP09-01](#oq-ep09-01) | How long are piece photos, reference images and PO attachments kept? | 09 |
| [OQ-EP09-02](#oq-ep09-02) | What is the maximum file size, and which types are allowed (images only, or PDF and other PO formats)? | 09 |
| [OQ-EP09-03](#oq-ep09-03) | What are the thumbnail and display pixel sizes, and how long does a signed file link last? | 09 |
| [OQ-EP10-01](#oq-ep10-01) | Who may see job run history and retry a failed job: the owner, or only operations? | 10 |
| [OQ-EP10-02](#oq-ep10-02) | How often, and through which channel, is a karigar reminded while a job stays overdue? | 10 |
| [OQ-EP10-03](#oq-ep10-03) | At what hour does the daily overdue-job check run? | 10 |
| [OQ-EP11-01](#oq-ep11-01) | Which events notify by WhatsApp, and which only in the app? | 11 |
| [OQ-EP11-05](#oq-ep11-05) | Should a failed account email (activation or reset) alert the owner or re-issue the link automatically? | 11 |
| [OQ-EP12-01](#oq-ep12-01) | Does the WhatsApp provider also store message data in India? | 12 |
| [OQ-EP12-02](#oq-ep12-02) | Which opt-out keywords are recognised, in which languages? | 12 |
| [OQ-EP12-03](#oq-ep12-03) | How long are inbound and outbound WhatsApp message bodies kept? | 12 |
| [OQ-EP12-04](#oq-ep12-04) | May operations staff, not only the Owner, register templates? | 12 |
| [OQ-EP13-03](#oq-ep13-03) | When the lead timer changes, do scheduled SLA jobs of leads already waiting move? | 13 |
| [OQ-EP13-04](#oq-ep13-04) | Should `readSettings` return the location id (uuids stay on the server), or should the story text change? | 13 |
| [OQ-EP14-01](#oq-ep14-01) | What are the exact readabilities and capacities of the real scales in the shop? | 14 |
| [OQ-EP14-02](#oq-ep14-02) | When the owner edits the readability of a scale already used by open parcels, do those parcels keep the old figure or take the new one? | 14 |
| [OQ-EP14-03](#oq-ep14-03) | Should the registry hold calibration dates and block a scale past its calibration date? | 14 |
| [OQ-EP14-04](#oq-ep14-04) | Is a scale tied to one counter, or can any staff use any scale? | 14 |
| [OQ-EP14-05](#oq-ep14-05) | Is a weighing above a scale's capacity warned and saved, or refused? | 14 |
| [OQ-EP15-03](#oq-ep15-03) | What is the full HUID format rule (length, characters)? | 15 |
| [OQ-EP15-04](#oq-ep15-04) | How are stone carats converted to grams, and to how many decimals? | 15 |
| [OQ-EP15-07](#oq-ep15-07) | Which inclusion types exist, and which are weighed in carats? | 15 |
| [OQ-EP15-08](#oq-ep15-08) | Should Reserve Next tag number return the same number on a retry (Idempotency-Key)? | 15 |
| [OQ-EP16-02](#oq-ep16-02) | Can a karigar with open jobs be deactivated if the owner takes the gold back first? | 16 |
| [OQ-EP16-03](#oq-ep16-03) | Should the workshop location be free text or an address with a map pin? | 16 |
| [OQ-EP17-01](#oq-ep17-01) | Who may add a customer: staff (mockup 11 "Add a customer and send wishes") or owner only (the mockups README places onboarding under owner-level)? | 17 |
| [OQ-EP17-02](#oq-ep17-02) | Can two customers share a phone (family members)? | 17 |
| [OQ-EP17-03](#oq-ep17-03) | How long is a deleted customer's anonymised history kept? | 17 |
| [OQ-EP17-04](#oq-ep17-04) | Are `city` and `notes` erased too when a customer is erased? | 17 |
| [OQ-EP18-01](#oq-ep18-01) | Is the pool one number or one per purity (22K and 18K)? | 18 |
| [OQ-EP18-02](#oq-ep18-02) | Who may post an opening or adjustment entry besides the owner? | 18 |
| [OQ-EP18-03](#oq-ep18-03) | Does unused gold returned by a karigar go back to the pool, and is it weighed in? | 18 |
| [OQ-EP19-01](#oq-ep19-01) | G3: what does "Order another from Vijay" copy from the sold piece? | 19 |
| [OQ-EP22-01](#oq-ep22-01) | Which pieces count in "With QC": draft only, or with_owner too? | 22 |
| [OQ-EP23-01](#oq-ep23-01) | Should a sent-back parcel keep its first tags for comparison? | 23 |
| [OQ-EP24-01](#oq-ep24-01) | Can the person who raised a problem withdraw it before the owner clears it, or only the owner? | 24 |
| [OQ-EP24-02](#oq-ep24-02) | Through which channel is the owner told of a raised problem, and is staff told first (A3, D8, EP-11 settings)? | 24 |
| [OQ-EP24-03](#oq-ep24-03) | Should a problem carry a category (stones, hallmark, missing piece, other) for reports? | 24 |
| [OQ-EP24-04](#oq-ep24-04) | Can a problem carry a photo, and where is it stored (EP-09)? | 24 |
| [OQ-EP25-02](#oq-ep25-02) | May a piece have more than one open proposal at once, on the same or different fields? | 25 |
| [OQ-EP25-03](#oq-ep25-03) | May the proposer withdraw a proposal before the owner decides? | 25 |
| [OQ-EP25-04](#oq-ep25-04) | Must the owner give a reason when refusing? | 25 |
| [OQ-EP26-01](#oq-ep26-01) | Must reference numbers and invoice numbers be unique, and in what format? | 26 |
| [OQ-EP26-02](#oq-ep26-02) | Is a mistaken stock-out ever reversible, and by whom? Mockup 06 says no edit at all. | 26 |
| [OQ-EP27-01](#oq-ep27-01) | What purity does recovered gold carry in the pool (for example 22K and 18K pieces melted together)? | 27 |
| [OQ-EP27-02](#oq-ep27-02) | Is the credited figure the tag net, or a re-weighed figure after melting, and who records any melting loss? | 27 |
| [OQ-EP27-03](#oq-ep27-03) | Can a staff member withdraw a pending request? | 27 |
| [OQ-EP27-04](#oq-ep27-04) | Must the owner give a reason when declining? | 27 |
| [OQ-EP29-01](#oq-ep29-01) | Where is the parser hosted, and does personal data leave India? D10 (India region) is decided for the system's own hosting; the parser provider must… | 29 |
| [OQ-EP29-02](#oq-ep29-02) | Which parser provider and model, and is the existing `@google/genai` dependency the choice? | 29 |
| [OQ-EP29-03](#oq-ep29-03) | What confidence thresholds make a field "check this" and a lead unreadable? | 29 |
| [OQ-EP29-04](#oq-ep29-04) | How long are attachments and raw messages kept? | 29 |
| [OQ-EP29-05](#oq-ep29-05) | How are several messages in one thread treated: one lead or several? | 29 |
| [OQ-EP29-06](#oq-ep29-06) | Which email address or mailbox is the shop inbox? | 29 |
| [OQ-EP30-01](#oq-ep30-01) | Is the customer told when a made piece is ready (mockup 18 "so the customer can be told"), by whom and through which channel (D8)? | 30 |
| [OQ-EP30-02](#oq-ep30-02) | Can one line link several pieces (for example a pair of bangles tagged separately)? | 30 |
| [OQ-EP31-01](#oq-ep31-01) | What is the card ranking rule: leads first (SCOPE-ANALYSIS §3) or stops first (prototype)? | 31 |
| [OQ-EP31-02](#oq-ep31-02) | A3: how long before the SLA does staff see a lead card (prototype: 2 hours)? | 31 |
| [OQ-EP31-03](#oq-ep31-03) | Should staff be able to dismiss or snooze a card? | 31 |
| [OQ-EP32-01](#oq-ep32-01) | How is "Metal lost this month" defined (mockup 08 0.71%, 4.3 g across all jobs)? | 32 |
| [OQ-EP33-01](#oq-ep33-01) | Should a wish be sent on the day for a leap-day birthday (29 February) in other years? | 33 |
| [OQ-EP33-02](#oq-ep33-02) | Is there one template per occasion, or several to choose from? | 33 |
| [OQ-EP33-03](#oq-ep33-03) | Should wishes sent show on the customer's history (EP-17)? | 33 |
| [OQ-EP34-01](#oq-ep34-01) | Who may send a broadcast: any staff member, or only the owner? | 34 |
| [OQ-EP34-02](#oq-ep34-02) | Is there a limit on how often one customer can receive broadcasts? | 34 |
| [OQ-EP35-01](#oq-ep35-01) | Which figures does each section show, beyond those listed in SCOPE-ANALYSIS App. F and mockup 08? | 35 |
| [OQ-EP35-02](#oq-ep35-02) | What periods are offered (day, week, month, custom), and what is the default? | 35 |
| [OQ-EP35-03](#oq-ep35-03) | Is export needed, and in which format? | 35 |
| [OQ-EP35-04](#oq-ep35-04) | Does any staff member see any report, or is every report owner-only? | 35 |
| [OQ-EP35-05](#oq-ep35-05) | Are report reads written to the audit log (EP-06)? | 35 |
| [OQ-EP36-01](#oq-ep36-01) | D9: which balances and printers does the shop use, and which interfaces do they support? | 36 |
| [OQ-EP36-02](#oq-ep36-02) | How does the browser reach a balance or printer: direct device access from the browser, or a small local program on the counter computer? | 36 |
| [OQ-EP36-03](#oq-ep36-03) | What does the tag label show (tag number, HUID, purity, weights), and which barcode format? | 36 |
| [OQ-EP36-04](#oq-ep36-04) | What does the parcel sheet show, and is it printed before tagging, after matching, or both (G8)? | 36 |
| [OQ-EP36-05](#oq-ep36-05) | What happens to a device reading that has more decimals than the registered readability? | 36 |
| [OQ-EP36-06](#oq-ep36-06) | Can staff scan to open a piece in stock search, or only at stock-out? | 36 |
| [OQ-EP36-07](#oq-ep36-07) | Does the karigar's own bench need any device support? | 36 |
| [OQ-EP38-01](#oq-ep38-01) | D1a: which backup and point-in-time features does the chosen provider's managed PostgreSQL include, at what retention, and in which India region are… | 38 |
| [OQ-EP38-02](#oq-ep38-02) | What is the recovery time target (how long may the shop be down)? | 38 |
| [OQ-EP38-03](#oq-ep38-03) | How long are backups kept? | 38 |
| [OQ-EP38-04](#oq-ep38-04) | How often is the restore drill run after launch? | 38 |
| [OQ-EP38-05](#oq-ep38-05) | G22: how is a DPDP deletion request handled in existing backups and after a restore? | 38 |
| [OQ-EP38-06](#oq-ep38-06) | Who approves a production restore: the owner, the operator, or both? | 38 |
| [OQ-EP39-01](#oq-ep39-01) | D10 is decided (India region) for the system's own hosting. Must every outside tool that holds personal data, backups or logs also keep them in India? | 39 |
| [OQ-EP39-04](#oq-ep39-04) | Who carries out the penetration test, and when? | 39 |
| [OQ-EP39-05](#oq-ep39-05) | Is a ticked-by-default consent box acceptable, or must staff ask each time? | 39 |
| [OQ-EP39-06](#oq-ep39-06) | How long may a deletion request take, and who may make one on the customer's behalf? | 39 |
| [OQ-EP39-07](#oq-ep39-07) | Do karigar phone numbers and staff phone numbers fall under the same deletion rules? | 39 |
| [OQ-EP40-01](#oq-ep40-01) | Which end-to-end flows are required before launch, and which can follow? | 40 |
| [OQ-EP40-02](#oq-ep40-02) | What test tooling is used for the web app and the karigar web app? | 40 |
| [OQ-EP41-01](#oq-ep41-01) | Does existing stock enter as in-stock directly, or does it pass the match gate or an owner check first? | 41 |
| [OQ-EP41-02](#oq-ep41-02) | Is existing stock re-weighed at import, or are register weights trusted? | 41 |
| [OQ-EP41-03](#oq-ep41-03) | How long is the parallel run, and who decides it has passed? | 41 |
| [OQ-EP41-04](#oq-ep41-04) | Which customer records have proof of WhatsApp consent? | 41 |
| [OQ-EP41-05](#oq-ep41-05) | In which spoken language is each karigar trained? The app itself is English only in v1 (G2 resolved; other languages in EP-44). | 41 |
| [OQ-EP42-01](#oq-ep42-01) | UX-SPEC §7 Q1: where does the gold rate come from: a provider, the owner each morning, or both? | 42 |
| [OQ-EP42-02](#oq-ep42-02) | Is the rate per purity (22K, 18K) or one rate converted by purity? | 42 |
| [OQ-EP42-03](#oq-ep42-03) | What is the piece value formula: pure gold × rate only, or also making charges, stone value and tax? | 42 |
| [OQ-EP42-04](#oq-ep42-04) | Is a piece's value fixed at tagging, or recomputed at each day's rate? | 42 |
| [OQ-EP42-05](#oq-ep42-05) | In which unit is money stored (paise or rupees), and how is it rounded? | 42 |
| [OQ-EP42-06](#oq-ep42-06) | Is the invoice amount typed from the external billing book or computed by the app? | 42 |
| [OQ-EP42-07](#oq-ep42-07) | Who sees values: owner only, or staff too? | 42 |
| [OQ-EP42-08](#oq-ep42-08) | Does the catalogue share ever show a price to customers? | 42 |
| [OQ-EP43-01](#oq-ep43-01) | What do the scoring rules count: pieces, stock-outs, pure gold, leads converted, or a mix (SCOPE-ANALYSIS §7 defers this)? | 43 |
| [OQ-EP43-02](#oq-ep43-02) | Is a score ever based on value, once EP-42 is on? | 43 |
| [OQ-EP43-03](#oq-ep43-03) | Who sees the leaderboard: the owner only, or all staff? | 43 |
| [OQ-EP43-04](#oq-ep43-04) | What periods does the leaderboard use (week, month, festival season)? | 43 |
| [OQ-EP43-05](#oq-ep43-05) | Does a scrap count toward performance (SCOPE-ANALYSIS §3 calls scrap "a second sale type")? | 43 |
| [OQ-EP43-06](#oq-ep43-06) | Does the owner's own selling count, given "No sales counted" today? | 43 |
| [OQ-EP43-07](#oq-ep43-07) | Are wishes sent, leads handled or parcels tagged part of performance, or only sales? | 43 |
| [OQ-EP44-01](#oq-ep44-01) | Which languages: Tamil and Hindi as on mockups 09 and 24, others, or a different set (UX-SPEC §7 Q4)? | 44 |
| [OQ-EP44-02](#oq-ep44-02) | Which screens: the karigar phone only, or staff and owner screens too? | 44 |
| [OQ-EP44-03](#oq-ep44-03) | Which WhatsApp messages need translated templates, and does a customer get a language preference? | 44 |
| [OQ-EP44-04](#oq-ep44-04) | Are weights shown with Latin digits in every language, or with the language's own digits? | 44 |
| [OQ-EP44-05](#oq-ep44-05) | Who translates and approves the texts, and who keeps them up to date when screens change? | 44 |
| [OQ-EP44-06](#oq-ep44-06) | Is the language a per-user setting only, or also a per-device setting for shared shop devices? | 44 |
| [OQ-EP45-01](#oq-ep45-01) | Setup key: confirm that a one-time key from environment configuration is acceptable as the guard for steps 1 and 2 (proposed). | 45 |
| [OQ-EP45-02](#oq-ep45-02) | Is GSTIN required, or optional for a shop that is not yet registered? (Proposed: optional, format-checked when given.) | 45 |
| [OQ-EP45-03](#oq-ep45-03) | Opening hours: are they used by the lead timer (A2: shop hours or clock hours), or only stored for display until A2 is answered? | 45 |
| [OQ-EP45-04](#oq-ep45-04) | Can the owner change the shop details (name, address, GSTIN, logo) after setup, and on which screen? (Proposed: on the shop settings page, EP-13; not… | 45 |
| [OQ-EP45-05](#oq-ep45-05) | Should step 5 also create the karigar master record (specialty, allowance), or only the karigar's user account? (Proposed: account only; the record… | 45 |
| [OQ-EP46-01](#oq-ep46-01) | Does "within 1 hour the owner needs to approve" mean one extra notice after 60 minutes, or a repeating one? | 46 |
| [OQ-EP46-02](#oq-ep46-02) | Which owner actions on a held return are allowed? | 46 |
| [OQ-EP46-03](#oq-ep46-03) | What tolerance makes a returned weight match the tag? | 46 |
| [OQ-EP46-04](#oq-ep46-04) | Should the HUID print on the memo? | 46 |
| [OQ-EP46-05](#oq-ep46-05) | Should the customer be told on WhatsApp about a memo? | 46 |
| [OQ-EP46-06](#oq-ep46-06) | How often is the overdue notice sent? | 46 |
| [OQ-EP46-07](#oq-ep46-07) | Are past due dates accepted on a new memo? | 46 |
| [OQ-EP46-08](#oq-ep46-08) | Does a memo sale convert a lead or link the piece to a lead line? | 46 |
| [OQ-EP46-09](#oq-ep46-09) | Where do the shop address and phone on the memo come from? | 46 |
| [OQ-EP46-10](#oq-ep46-10) | Is gold on approval counted in the custody and gold-location reads? | 46 |
| [OQ-EP46-11](#oq-ep46-11) | Must the lead on a memo belong to the memo customer? | 46 |

## X

### Cross-cutting decisions and gaps (D, A, Q and G series)

#### OQ-X-01

- **Question:** D1: which backend approach (Supabase, Firebase or an own Node + TypeScript API)?
- **Status:** Answered
- **Sources:**
  - docs/decisions/D1-backend-approach.md (Decision, Option A/B/C comparison)
  - docs/PRODUCTION-SCOPE.md §4 row D1
  - docs/epics/README.md "Open decisions" table
  - docs/EPICS.md (backend decided line)
  - .agents/tasks/d1-option-c/report.md and review.md
- **Answer:** Option C: own Node + TypeScript API with managed PostgreSQL in an India region on one cloud provider. Supabase and other managed backend platforms are not used.
- **Decided by / when:** Owner, 15 November 2026
- **Decided in:** `docs/decisions/D1-backend-approach.md`; docs/PRODUCTION-SCOPE.md §4

#### OQ-X-02

- **Question:** D1 "Questions for the owner" (1): how many developers will build this, and do they know Node APIs or Supabase?
- **Status:** Answered
- **Sources:**
  - docs/decisions/D1-backend-approach.md ("Questions for the owner")
- **Answer:** The record marks all three questions answered by the Option C decision. The individual answers (team size, Node experience) are not written down.
- **Decided by / when:** Owner (implied by the decision)
- **Decided in:** `docs/decisions/D1-backend-approach.md`
- **Note:** Marked Answered because the decision record says so. The record does not state the facts asked about.

#### OQ-X-03

- **Question:** D1 "Questions for the owner" (2): is a short outage of a hosted service acceptable, or must the shop keep working regardless?
- **Status:** Answered
- **Sources:**
  - docs/decisions/D1-backend-approach.md ("Questions for the owner")
- **Answer:** Answered by the Option C decision, chosen partly to avoid reliance on one vendor's network access (India block risk of Supabase). No explicit outage tolerance is recorded.
- **Decided by / when:** Owner (implied by the decision)
- **Decided in:** `docs/decisions/D1-backend-approach.md`
- **Note:** Same caveat as the previous D1 question.

#### OQ-X-04

- **Question:** D1 "Questions for the owner" (3): is there a monthly budget ceiling for hosting?
- **Status:** Answered
- **Sources:**
  - docs/decisions/D1-backend-approach.md ("Questions for the owner")
- **Answer:** Marked answered by the Option C decision. No budget figure is recorded anywhere in the repository.
- **Decided by / when:** Owner (implied by the decision)
- **Decided in:** `docs/decisions/D1-backend-approach.md`
- **Note:** Marked Answered only because the record says so; no figure exists, so a reader needing a budget has nothing to use.

#### OQ-X-05

- **Question:** D1a: which cloud provider hosts the environments, database, API and file storage?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-01-repository-environments-and-ci.md §17; docs/stories/EP-01-stories.md "Open questions affecting these stories" (EP-01-S12, S13)
  - docs/epics/EP-02-database-and-data-model.md §17; docs/stories/EP-02-stories.md "Open questions affecting these stories" (EP-02-S1)
  - docs/epics/EP-03-api-foundation.md §17; docs/stories/EP-03-stories.md "Open questions affecting these stories" (EP-03-S6)
  - docs/epics/EP-09-file-storage.md §17; docs/stories/EP-09-stories.md "Open questions affecting these stories" (EP-09-S1)
  - docs/stories/EP-01-stories.md, inline note in EP-01-S12, EP-01-S13
  - docs/stories/EP-09-stories.md, inline note in EP-09-S1
  - docs/PRODUCTION-SCOPE.md §4 row D1a
  - docs/epics/README.md "Open decisions" table
  - docs/decisions/D1-backend-approach.md ("Still open" list, struck through)
  - .agents/tasks/jewelops---jewellery-enterprise-suite-ep09-files-2026-11-22/pr-body.md "Open items" (D1a open at the time)
- **Answer:** AWS, Mumbai region (ap-south-1): S3 for files, RDS for PostgreSQL, API on an AWS compute service chosen when deployment is built (EP-01-S12). SeaweedFS and Docker PostgreSQL stand in locally.
- **Decided by / when:** Owner, 22 November 2026
- **Decided in:** `docs/decisions/D1-backend-approach.md`; docs/PRODUCTION-SCOPE.md §4
- **Note:** The EP-01, EP-02, EP-03, EP-09 epics and stories still list D1a as open. The choice of AWS compute service for the API is not made (see OQ-EP01 deploy targets).

#### OQ-X-06

- **Question:** D2: which database (PostgreSQL class or a document database)?
- **Status:** Answered
- **Sources:**
  - docs/PRODUCTION-SCOPE.md §4 row D2
  - docs/epics/README.md "Open decisions" table
  - docs/decisions/D1-backend-approach.md
- **Answer:** PostgreSQL (managed, via D1).
- **Decided by / when:** Owner, with D1
- **Decided in:** `docs/decisions/D1-backend-approach.md`; docs/PRODUCTION-SCOPE.md §4

#### OQ-X-07

- **Question:** D3: WebSocket or Server-Sent Events for the live channel?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-07-live-channel.md §17; docs/stories/EP-07-stories.md "Open questions affecting these stories" (EP-07-S1, S3, S8)
  - docs/epics/EP-08-front-end-production-foundation.md §17; docs/stories/EP-08-stories.md "Open questions affecting these stories" (EP-08-S8, S10)
  - docs/stories/EP-07-stories.md, inline note in EP-07-S1, EP-07-S3, EP-07-S8
  - docs/stories/EP-08-stories.md, inline note in EP-08-S8, EP-08-S10
  - docs/PRODUCTION-SCOPE.md §4 row D3
  - docs/setup/live.md "Transport"
  - docs/followups.md FU-015
  - .agents/tasks/jewelops---jewellery-enterprise-suite-ep07-live-2026-11-22/plan.md and pr-body.md ("D3 confirmation")
  - docs/epics/README.md "Open decisions" table (row D3 not marked decided)
- **Answer:** Server-Sent Events over HTTP, no WebSocket. Presence uses HTTP heartbeats (join and leave operations).
- **Decided by / when:** Owner, 22 November 2026
- **Decided in:** docs/PRODUCTION-SCOPE.md §4 row D3; `docs/setup/live.md`
- **Note:** EP-07 and EP-08 epics, their stories and the epics README still list D3 as open. The EP-07 PR asked the owner to confirm; no later confirmation is recorded.

#### OQ-X-08

- **Question:** D4: how do users sign in (phone + WhatsApp OTP, SMS OTP or phone + password)?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-04-authentication.md §17; docs/stories/EP-04-stories.md "Open questions affecting these stories" (EP-04-S1 to S10, S14)
  - docs/epics/EP-05-users-roles-and-permissions.md §17; docs/stories/EP-05-stories.md "Open questions affecting these stories" (EP-05-S4, S5)
  - docs/epics/EP-16-karigar-master.md §17; docs/stories/EP-16-stories.md "Open questions affecting these stories" (EP-16-S3, S4, S6)
  - docs/epics/EP-20-karigar-portal-pwa.md §17; docs/stories/EP-20-stories.md "Open questions affecting these stories" (EP-20-S1, S2)
  - docs/PRODUCTION-SCOPE.md §4 row D4
  - docs/epics/README.md "Open decisions" table
  - .agents/tasks/jgd-owner-decisions-d4-d7/review.md
- **Answer:** Phone number + password for every user. Single-use activation link (24 h) and reset link (1 h) by email; 5 wrong passwords lock the account for 15 minutes; no OTP sign-in in v1. Phone numbers are unique per shop and every user has an email address.
- **Decided by / when:** Owner
- **Decided in:** `docs/decisions/D4-sign-in.md`

#### OQ-X-09

- **Question:** D4a: which email provider sends activation, reset and alert emails?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-04-authentication.md §17; docs/stories/EP-04-stories.md "Open questions affecting these stories" (EP-04-S4)
  - docs/epics/EP-11-notifications-engine.md §17; docs/stories/EP-11-stories.md "Open questions affecting these stories" (EP-11-S12)
  - docs/epics/EP-45-shop-setup-wizard.md §17; docs/stories/EP-45-stories.md "Open questions affecting these stories" (EP-45-S3, S7)
  - docs/stories/EP-04-stories.md, inline note in EP-04-S4
  - docs/stories/EP-11-stories.md, inline note in EP-11-S12
  - docs/stories/EP-45-stories.md, inline note in EP-45-S3
  - docs/PRODUCTION-SCOPE.md §4 row D4a (still "Open")
  - docs/epics/README.md "Open decisions" table (row D4a "Open")
  - docs/decisions/D4-sign-in.md "Still open"
  - .agents/tasks/ep11-notifications/plan.md "Open questions: the user's answers" (#9)
  - docs/setup/notifications.md
- **Answer:** Gmail SMTP through nodemailer, behind one EmailSender interface (`ACCOUNT_EMAIL_MODE=gmail`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`).
- **Decided by / when:** User, during EP-11 planning (2026-11)
- **Decided in:** `.agents/tasks/ep11-notifications/plan.md`; `docs/setup/notifications.md`; docs/followups.md FU-004 (closed), FU-052
- **Note:** PRODUCTION-SCOPE §4, the epics README, the D4 record and the EP-04, EP-45 epics still say Open. See the next entry for the unconfirmed account type.

#### OQ-X-10

- **Question:** Which Gmail account type and from address does production use (personal Gmail sends about 500 mails a day, Google Workspace about 2,000)?
- **Status:** Unanswered
- **Sources:**
  - docs/followups.md FU-052
- **Note:** The owner is asked to confirm a Workspace account and from address before go-live, and where the app password is stored (D1a secret store). No answer recorded.

#### OQ-X-11

- **Question:** D5: what form does the karigar app take (PWA, native app, plain web app)?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-20-karigar-portal-pwa.md §17; docs/stories/EP-20-stories.md "Open questions affecting these stories" (EP-20-S2)
  - docs/PRODUCTION-SCOPE.md §4 row D5
  - docs/epics/README.md "Open decisions" table
  - .agents/tasks/docs-d5-d6/report.md
- **Answer:** A React web app opened in the phone browser, same codebase as the staff app. Not native; no PWA was asked for.
- **Decided by / when:** Owner, 22 November 2026
- **Decided in:** `docs/decisions/D5-D6-karigar-app.md`

#### OQ-X-12

- **Question:** D6: do karigars need offline use (none, read-only or queued updates)?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-07-live-channel.md §17; docs/stories/EP-07-stories.md "Open questions affecting these stories" (EP-07-S6, S7)
  - docs/epics/EP-08-front-end-production-foundation.md §17; docs/stories/EP-08-stories.md "Open questions affecting these stories" (EP-08-S11; EP-08-S11)
  - docs/epics/EP-20-karigar-portal-pwa.md §17; docs/stories/EP-20-stories.md "Open questions affecting these stories" (EP-20-S10a, S12a, S12b)
  - docs/PRODUCTION-SCOPE.md §4 row D6
  - docs/epics/README.md "Open decisions" table
- **Answer:** Online only in v1. No offline queue, cache or sync. The connection-lost state stays, actions needing the server are disabled with a reason, and the live channel catches up on reconnect (full refetch if the gap is past the replay window). EP-20-S12a and S12b are deferred.
- **Decided by / when:** Owner, 22 November 2026
- **Decided in:** `docs/decisions/D5-D6-karigar-app.md`

#### OQ-X-13

- **Question:** D7: does v1 have branches or several shops?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-02-database-and-data-model.md §17; docs/stories/EP-02-stories.md "Open questions affecting these stories" (EP-02-S1, S3, S4, S9, S12)
  - docs/epics/EP-05-users-roles-and-permissions.md §17; docs/stories/EP-05-stories.md "Open questions affecting these stories" (EP-05-S4, S11)
  - docs/epics/EP-07-live-channel.md §17; docs/stories/EP-07-stories.md "Open questions affecting these stories" (EP-07-S2, S4, S8, S9, S11)
  - docs/epics/EP-08-front-end-production-foundation.md §17; docs/stories/EP-08-stories.md "Open questions affecting these stories" (EP-08-S12, S14, S16)
  - docs/epics/EP-13-shop-settings.md §17; docs/stories/EP-13-stories.md "Open questions affecting these stories" (EP-13-S1)
  - docs/epics/EP-17-customer-master.md §17; docs/stories/EP-17-stories.md "Open questions affecting these stories" (EP-17-S1, S8)
  - docs/epics/EP-18-metal-pool-ledger.md §17; docs/stories/EP-18-stories.md "Open questions affecting these stories" (EP-18-S1, S10, S11)
  - docs/epics/EP-19-order-copy-and-karigar-jobs.md §17; docs/stories/EP-19-stories.md "Open questions affecting these stories" (EP-19-S1, S8, S10)
  - docs/epics/EP-21-parcel-intake-and-tagging.md §17; docs/stories/EP-21-stories.md "Open questions affecting these stories" (EP-21-S2, S10)
  - docs/epics/EP-22-stock-and-piece-lifecycle.md §17; docs/stories/EP-22-stories.md "Open questions affecting these stories" (EP-22-S1, S3, S10)
  - docs/epics/EP-24-stop-the-line.md §17; docs/stories/EP-24-stories.md "Open questions affecting these stories" (EP-24-S1, EP-24-S8)
  - docs/epics/EP-26-stock-out.md §17; docs/stories/EP-26-stories.md "Open questions affecting these stories" (EP-26-S1, S13)
  - docs/epics/EP-28-leads-manual-intake-and-inbox.md §17; docs/stories/EP-28-stories.md "Open questions affecting these stories" (EP-28-S1, S6, S7, S13)
  - docs/epics/EP-31-staff-today-home.md §17; docs/stories/EP-31-stories.md "Open questions affecting these stories" (EP-31-S1, S8)
  - docs/epics/EP-32-owner-decisions-home.md §17; docs/stories/EP-32-stories.md "Open questions affecting these stories" (EP-32-S1, S9)
  - docs/epics/EP-35-reports.md §17; docs/stories/EP-35-stories.md "Open questions affecting these stories" (EP-35-S1, S2, S12)
  - docs/epics/EP-41-launch-and-data-migration.md §17; docs/stories/EP-41-stories.md "Open questions affecting these stories" (EP-41-S8, S13)
  - docs/PRODUCTION-SCOPE.md §4 row D7
  - docs/epics/README.md "Open decisions" table
  - .agents/tasks/jgd-owner-decisions-d4-d7/review.md
- **Answer:** One shop, no branches. Every business table carries a shop ID; uniqueness (tag number, HUID, phone) is scoped to the shop; the server sets the shop from the session. Multi-shop is deferred. Several owners per shop allowed; an owner belongs to one shop.
- **Decided by / when:** Owner
- **Decided in:** `docs/decisions/tenancy-and-branches.md`

#### OQ-X-14

- **Question:** Was the location ID rule ("Main shop" location on pieces, parcels, trays, pool entries and scales) an owner decision?
- **Status:** Unanswered
- **Sources:**
  - docs/decisions/tenancy-and-branches.md "Location ID for future branches (owner decision)"
  - .agents/tasks/jgd-owner-decisions-d4-d7/review.md (issue 1)
- **Note:** The decision record labels the rule "owner decision", but the reviewer found no supporting message in the brief and asked for confirmation. No confirmation is recorded.

#### OQ-X-15

- **Question:** If two karigars share one phone, or a karigar has no phone of their own, how do they get a portal account?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-05-users-roles-and-permissions.md §17; docs/stories/EP-05-stories.md "Open questions affecting these stories" (EP-05-S4, S13)
  - docs/epics/EP-16-karigar-master.md §17; docs/stories/EP-16-stories.md "Open questions affecting these stories"
  - docs/stories/EP-19-stories.md, inline note in EP-19-S6
  - .agents/tasks/jgd-owner-decisions-d4-d7/review.md (issue 5)
  - .agents/tasks/jewelops-ep15-ep19/ep19/plan.md "User decisions" (3b)
- **Answer:** They do not: phone numbers are unique (D4) and sign-in is by phone. Staff or the owner can record accept, start and mark-ready for the karigar (user decision 3b), and the audit actor is whoever pressed the button.
- **Decided by / when:** D4 (owner) for the phone rule; user decision 3b in the EP-19 plan for the workaround
- **Decided in:** `docs/decisions/D4-sign-in.md`; `.agents/tasks/jewelops-ep15-ep19/ep19/plan.md`
- **Note:** The EP-16 epic still words the "no portal account" option as proposed. A review noted the owner never decided it explicitly; it follows from D4 plus decision 3b.

#### OQ-X-16

- **Question:** D8: which WhatsApp provider sends messages (Meta Cloud API directly or a Business Solution Provider)?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-11-notifications-engine.md §17; docs/stories/EP-11-stories.md "Open questions affecting these stories" (EP-11-S2, S9, S13)
  - docs/epics/EP-12-whatsapp-integration.md §17; docs/stories/EP-12-stories.md "Open questions affecting these stories" (EP-12-S1, S2, S3, S4, S6)
  - docs/epics/EP-29-leads-automatic-po-intake.md §17; docs/stories/EP-29-stories.md "Open questions affecting these stories" (EP-29-S1, S3, S11)
  - docs/stories/EP-11-stories.md, inline note in EP-11-S2, EP-11-S13
  - docs/stories/EP-12-stories.md, inline note in EP-12-S1, EP-12-S3, EP-12-S4, EP-12-S6
  - docs/stories/EP-29-stories.md, inline note in EP-29-S1, EP-29-S3
  - docs/PRODUCTION-SCOPE.md §4 row D8 (still open)
  - docs/epics/README.md "Open decisions" table (row D8 open)
  - docs/setup/notifications.md
  - .agents/tasks/ep11-notifications/plan.md (#3)
  - .agents/tasks/ep12-whatsapp/plan.md "Decisions already made by the user"
- **Answer:** Meta WhatsApp Cloud API directly. Template references are Meta template names (`notification_templates.whatsapp_template_ref`).
- **Decided by / when:** User, during EP-11 planning (2026-11)
- **Decided in:** `.agents/tasks/ep11-notifications/plan.md`; `docs/setup/notifications.md`
- **Note:** PRODUCTION-SCOPE and the epics README still list D8 as open.

#### OQ-X-17

- **Question:** D8 (templates): which WhatsApp templates are approved, what is the approval lead time, does edited text need new approval, and what does the provider return (read receipts, replied-to id)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-25-edit-proposals.md §17; docs/stories/EP-25-stories.md "Open questions affecting these stories" (EP-25-S5)
  - docs/epics/EP-33-wishes.md §17; docs/stories/EP-33-stories.md "Open questions affecting these stories" (EP-33-S4, S7, S8)
  - docs/epics/EP-34-broadcast-and-catalogue-share.md §17; docs/stories/EP-34-stories.md "Open questions affecting these stories" (EP-34-S4, S7, S9, S11, S13)
  - docs/stories/EP-12-stories.md, inline note in EP-12-S2
  - docs/stories/EP-33-stories.md, inline note in EP-33-S4, EP-33-S7, EP-33-S8
  - docs/stories/EP-34-stories.md, inline note in EP-34-S4, EP-34-S7, EP-34-S9, EP-34-S11, EP-34-S13
  - docs/stories/EP-29-stories.md, inline note in EP-29-S11
  - docs/stories/EP-30-stories.md, inline note in EP-30-S5
  - .agents/tasks/ep12-whatsapp/plan.md "Open questions" (D8 template approval lead time; FU-080 and FU-083 named there)
- **Note:** Operational: needs a real Meta business account. The EP-12 plan builds against a fake provider and records the questions as follow-ups for the owner.

#### OQ-X-18

- **Question:** D9: are weights typed by hand or read from the balance?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-14-scale-registry.md §17; docs/stories/EP-14-stories.md "Open questions affecting these stories" (EP-14-S1)
  - docs/epics/EP-21-parcel-intake-and-tagging.md §17; docs/stories/EP-21-stories.md "Open questions affecting these stories" (EP-21-S2, S6)
  - docs/stories/EP-14-stories.md, inline note in EP-14-S1
  - docs/stories/EP-21-stories.md, inline note in EP-21-S2, EP-21-S6
  - docs/PRODUCTION-SCOPE.md §4 row D9 (still open)
  - docs/epics/README.md "Open decisions" table (row D9 open)
  - docs/setup/scales.md
  - .agents/tasks/ep14-scale-registry/plan.md
  - .agents/tasks/ep21-parcel-tagging/plan.md
- **Answer:** Typed by hand for now. Reading from the balance comes later in EP-36, once a weighing scale API is found. The scale registry holds no model, port or serial number.
- **Decided by / when:** User, 2026-11-29 / 2026-12-01
- **Decided in:** docs/epics/EP-14-scale-registry.md §17; `docs/setup/scales.md`
- **Note:** PRODUCTION-SCOPE still recommends direct reading and lists D9 as open. The device questions of EP-36 are separate and open.

#### OQ-X-19

- **Question:** D10: which hosting region (India or elsewhere)?
- **Status:** Answered
- **Sources:**
  - docs/PRODUCTION-SCOPE.md §4 row D10
  - docs/epics/README.md "Open decisions" table
  - docs/decisions/D1-backend-approach.md
- **Answer:** India: AWS Mumbai (ap-south-1).
- **Decided by / when:** Owner
- **Decided in:** `docs/decisions/D1-backend-approach.md`; docs/PRODUCTION-SCOPE.md §4

#### OQ-X-20

- **Question:** Does staging have to run in the same India region as production?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-01-repository-environments-and-ci.md §17; docs/stories/EP-01-stories.md "Open questions affecting these stories" (EP-01-S6, S12, S13)
- **Note:** D10 and D1a say "India region, all in one account and region" for the product but do not mention staging. EP-01-S12 deploy is not built.

#### OQ-X-21

- **Question:** A2: does the 8-hour lead timer count shop hours or clock hours?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-10-background-jobs.md §17; docs/stories/EP-10-stories.md "Open questions affecting these stories" (EP-13)
  - docs/epics/EP-13-shop-settings.md §17; docs/stories/EP-13-stories.md "Open questions affecting these stories" (EP-13-S4, S11)
  - docs/epics/EP-28-leads-manual-intake-and-inbox.md §17; docs/stories/EP-28-stories.md "Open questions affecting these stories" (EP-28-S8, S9)
  - docs/epics/EP-32-owner-decisions-home.md §17; docs/stories/EP-32-stories.md "Open questions affecting these stories" (EP-32-S6, S8)
  - docs/epics/EP-45-shop-setup-wizard.md §17; docs/stories/EP-45-stories.md "Open questions affecting these stories" (EP-45-S6)
  - docs/stories/EP-10-stories.md, inline note in EP-10-S5
  - docs/stories/EP-13-stories.md, inline note in EP-13-S4, EP-13-S11
  - docs/stories/EP-28-stories.md, inline note in EP-28-S8, EP-28-S9
  - docs/stories/EP-32-stories.md, inline note in EP-32-S6, EP-32-S8
  - docs/stories/EP-45-stories.md, inline note in EP-45-S6
  - docs/ux/SCOPE-ANALYSIS.md §5 assumptions A2 and §6 Q7
  - docs/epics/README.md "Open decisions" table
  - docs/setup/settings.md "Decisions"
  - .agents/tasks/ep13-shop-settings/plan.md
  - .agents/tasks/jewelops---jewellery-enterprise-suite-ep28-leads/plan.md
- **Answer:** Clock hours; the shop has no fixed hours. The lead-timer label reads "clock hours". EP-13-S11 (shop hours and holidays) is deferred. EP-45 opening hours are therefore display only.
- **Decided by / when:** Owner, 2026-11-28
- **Decided in:** `docs/setup/settings.md`; docs/epics/EP-13-shop-settings.md §17
- **Note:** EP-10, EP-28, EP-32 and EP-45 epics still list A2 as open. The EP-45 reading (opening hours stored for display only) follows from the answer; EP-45 is not built.

#### OQ-X-22

- **Question:** A3: are staff warned about a late lead before the owner, and is that a setting or a fixed rule?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-11-notifications-engine.md §17; docs/stories/EP-11-stories.md "Open questions affecting these stories" (EP-11-S3, S6, S7)
  - docs/epics/EP-13-shop-settings.md §17; docs/stories/EP-13-stories.md "Open questions affecting these stories" (EP-13-S5)
  - docs/epics/EP-28-leads-manual-intake-and-inbox.md §17; docs/stories/EP-28-stories.md "Open questions affecting these stories" (EP-28-S9)
  - docs/epics/EP-32-owner-decisions-home.md §17; docs/stories/EP-32-stories.md "Open questions affecting these stories" (EP-32-S6)
  - docs/stories/EP-11-stories.md, inline note in EP-11-S3, EP-11-S6
  - docs/stories/EP-13-stories.md, inline note in EP-13-S5
  - docs/stories/EP-28-stories.md, inline note in EP-28-S9
  - docs/stories/EP-32-stories.md, inline note in EP-32-S6
  - docs/ux/SCOPE-ANALYSIS.md assumption A3
  - docs/setup/settings.md
  - docs/setup/notifications.md
  - .agents/tasks/ep11-notifications/plan.md (#2)
- **Answer:** A setting: `lateLeadAudience` is "Staff first, then me" (default) or "Only me". The owner is told after the escalation wait (4 hours, see EP-11).
- **Decided by / when:** User, EP-11 planning and owner 2026-11-28
- **Decided in:** `docs/setup/settings.md`; `docs/setup/notifications.md`
- **Note:** The "by which channel" part follows the EP-11 channel settings (see EP-11 entries).

#### OQ-X-23

- **Question:** A4: does a piece stay sellable while an edit proposal is open, or does it need a seventh state ("frozen pending edit")?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-22-stock-and-piece-lifecycle.md §17; docs/stories/EP-22-stories.md "Open questions affecting these stories" (EP-22-S6)
  - docs/epics/EP-25-edit-proposals.md §17; docs/stories/EP-25-stories.md "Open questions affecting these stories" (EP-25-S2, EP-25-S11)
  - docs/epics/EP-26-stock-out.md §17; docs/stories/EP-26-stories.md "Open questions affecting these stories" (EP-26-S2, S8)
  - docs/epics/EP-30-lead-conversion.md §17; docs/stories/EP-30-stories.md "Open questions affecting these stories" (EP-30-S3, S4)
  - docs/stories/EP-22-stories.md, inline note in EP-22-S6
  - docs/stories/EP-25-stories.md, inline note in EP-25-S2, EP-25-S11
  - docs/stories/EP-26-stories.md, inline note in EP-26-S2, EP-26-S8
  - docs/stories/EP-30-stories.md, inline note in EP-30-S3, EP-30-S4
  - docs/ux/SCOPE-ANALYSIS.md assumption A4 and §6 table
- **Note:** Stories assume it stays sellable and the proposal is voided if the piece sells. No owner answer recorded.

#### OQ-X-24

- **Question:** A5: is it confirmed that melting always needs the owner and staff can only request it?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-27-scrap.md §17; docs/stories/EP-27-stories.md "Open questions affecting these stories" (EP-27-S2, S6, S7)
  - docs/stories/EP-27-stories.md, inline note in EP-27-S2
  - docs/ux/SCOPE-ANALYSIS.md assumption A5
- **Note:** Treated as an assumption in the stories and the permission matrix. No owner confirmation recorded.

#### OQ-X-25

- **Question:** Q5a: which tolerance model (flat, percentage, per piece or hybrid) and what figure decides "the weights disagree"?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-23-exact-match-gate-and-owner-clearance.md §17; docs/stories/EP-23-stories.md "Open questions affecting these stories" (EP-23-S1)
  - docs/ux/SCOPE-ANALYSIS.md Appendix C (Q5a), Appendix D, Appendix E
- **Answer:** Superseded by the exact-match rule. Parcels must match exactly; the allowance is derived from the weighings (half the scale readability per weighing), so there is no tolerance field and nothing to tune.
- **Decided by / when:** Owner, 1 November 2026 (Appendix D/E)
- **Decided in:** docs/ux/SCOPE-ANALYSIS.md Appendix D, E
- **Note:** Q5a is also listed in the EP-23 epic as "superseded". The remaining parts of that EP-23 bullet (Q5c) are tracked separately.

#### OQ-X-26

- **Question:** Q5b: is the intake check only reconciliation A (inside the parcel), with karigar wastage settled per job? And when is the job settlement (G23) computed?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-19-order-copy-and-karigar-jobs.md §17; docs/stories/EP-19-stories.md "Open questions affecting these stories" (EP-19-S12)
  - docs/epics/EP-16-karigar-master.md §17; docs/stories/EP-16-stories.md "Open questions affecting these stories" (EP-16-S10)
  - docs/stories/EP-19-stories.md, inline note in EP-19-S12
  - docs/stories/EP-16-stories.md, inline note in EP-16-S10
  - docs/stories/EP-18-stories.md, inline note in EP-18-S3, EP-18-S7
  - docs/ux/SCOPE-ANALYSIS.md Appendix C (Q5b)
  - docs/setup/order-copy.md (4a)
  - .agents/tasks/jewelops-ep15-ep19/ep19/plan.md "User decisions" (4a)
- **Answer:** Settled per job, when the parcel is released (reconciliation B). The exact-match check at intake (reconciliation A) stays in EP-23.
- **Decided by / when:** User, decision 4a in the EP-19 plan
- **Decided in:** `docs/setup/order-copy.md`; `.agents/tasks/jewelops-ep15-ep19/ep19/plan.md`
- **Note:** The EP-16, EP-18 and EP-19 epics still list this as open.

#### OQ-X-27

- **Question:** G23: is a settlement loss above the karigar's allowance booked against the karigar's account, who sees the flag, and does it change the scorecard?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-18-metal-pool-ledger.md §17; docs/stories/EP-18-stories.md "Open questions affecting these stories" (EP-18-S3, S7, S11)
  - docs/epics/EP-19-order-copy-and-karigar-jobs.md §17; docs/stories/EP-19-stories.md "Open questions affecting these stories" (EP-19-S12)
  - docs/epics/EP-23-exact-match-gate-and-owner-clearance.md §17; docs/stories/EP-23-stories.md "Open questions affecting these stories" (EP-23-S8, S11)
  - docs/stories/EP-19-stories.md, inline note in EP-19-S12
  - docs/stories/EP-23-stories.md, inline note in EP-23-S8, EP-23-S11
  - docs/stories/EP-18-stories.md, inline note in EP-18-S11
  - docs/followups.md FU-075, FU-045(5)
  - docs/setup/order-copy.md (4a)
- **Note:** Decision 4a left the yes/no part unanswered. Built: nothing is booked (no ledger of gold a karigar owes exists); the flag is readable by the owner only.

#### OQ-X-28

- **Question:** Q5c: what are the largest and smallest parcels the shop receives?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-21-parcel-intake-and-tagging.md §17; docs/stories/EP-21-stories.md "Open questions affecting these stories" (EP-21-S3)
  - docs/epics/EP-23-exact-match-gate-and-owner-clearance.md §17; docs/stories/EP-23-stories.md "Open questions affecting these stories" (EP-23-S1)
  - docs/stories/EP-21-stories.md, inline note in EP-21-S3
  - docs/ux/SCOPE-ANALYSIS.md Appendix C (Q5c)
  - .agents/tasks/ep21-parcel-tagging/plan.md (FU-EP21-06)
- **Note:** Needed to sanity-check the ceiling and to size tray limits. The EP-21 plan sets no business limit (only the 5000-weighing computation limit). No figures supplied.

#### OQ-X-29

- **Question:** Q5d: for a gap above 0 and within the ceiling (the last-digit case), release and log, or treat as a mismatch?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-14-scale-registry.md §17; docs/stories/EP-14-stories.md "Open questions affecting these stories" (EP-14-S10)
  - docs/epics/EP-23-exact-match-gate-and-owner-clearance.md §17; docs/stories/EP-23-stories.md "Open questions affecting these stories" (EP-23-S2, S5)
  - docs/epics/EP-40-automated-testing.md §17; docs/stories/EP-40-stories.md "Open questions affecting these stories" (EP-40-S3)
  - docs/stories/EP-23-stories.md, inline note in EP-23-S2, EP-23-S5
  - docs/stories/EP-40-stories.md, inline note in EP-40-S3
  - docs/ux/SCOPE-ANALYSIS.md Appendix D and "Still genuinely open" in Appendix E
  - docs/ux/UX-DESIGN.md deviation D-18
- **Note:** The prototype and the EP-23 stories implement release-and-log (the recommended option); the design assumes it. The scope analysis still lists the question open and no owner confirmation is recorded.

#### OQ-X-30

- **Question:** App. B sub-question 1: does the metal pool already exist in the owner's books, and what is the opening balance?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-18-metal-pool-ledger.md §17; docs/stories/EP-18-stories.md "Open questions affecting these stories" (EP-18-S2)
  - docs/epics/EP-41-launch-and-data-migration.md §17; docs/stories/EP-41-stories.md "Open questions affecting these stories" (EP-41-S6, S12)
  - docs/stories/EP-18-stories.md, inline note in EP-18-S2, EP-18-S11
  - docs/stories/EP-41-stories.md, inline note in EP-41-S6
  - docs/ux/SCOPE-ANALYSIS.md Appendix B
  - docs/followups.md FU-045(1)
  - .agents/tasks/ep18-metal-pool/plan.md "Open decisions treated as follow-ups"
- **Note:** Built reading: the owner records one opening entry on an empty ledger; no figure is assumed. EP-41 may post it instead.

#### OQ-X-31

- **Question:** App. B sub-question 2: when a piece is scrapped, is its stone weight recovered and tracked, or written off?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-18-metal-pool-ledger.md §17; docs/stories/EP-18-stories.md "Open questions affecting these stories" (EP-18-S6, S11)
  - docs/epics/EP-27-scrap.md §17; docs/stories/EP-27-stories.md "Open questions affecting these stories" (EP-27-S6)
  - docs/stories/EP-18-stories.md, inline note in EP-18-S6
  - docs/stories/EP-27-stories.md, inline note in EP-27-S6
  - docs/ux/SCOPE-ANALYSIS.md Appendix B
  - docs/followups.md FU-044, FU-045(6)
- **Note:** Built reading: only net gold (gross less stones) is credited; stones are not tracked.

#### OQ-X-32

- **Question:** App. B sub-question 3: is scrap ever sold outward to a refiner, or only reused in-house?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-27-scrap.md §17; docs/stories/EP-27-stories.md "Open questions affecting these stories" (EP-27-S6)
  - docs/ux/SCOPE-ANALYSIS.md Appendix B (Q6 sub-questions)
- **Note:** Q6 itself is answered (in-house reuse only, see the scope-area entry); this sub-question is not.

#### OQ-X-33

- **Question:** Q10: is a sale credited to one staff member, or can it be split between two? Should staff ids be kept on sales for attribution?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-26-stock-out.md §17; docs/stories/EP-26-stories.md "Open questions affecting these stories" (EP-26-S6, S9)
  - docs/epics/EP-43-staff-gamification.md §17; docs/stories/EP-43-stories.md "Open questions affecting these stories" (EP-43-S12)
  - docs/epics/EP-05-users-roles-and-permissions.md §17; docs/stories/EP-05-stories.md "Open questions affecting these stories" (EP-43 and SCOPE-ANALYSIS Q10)
  - docs/stories/EP-26-stories.md, inline note in EP-26-S6, EP-26-S9
  - docs/stories/EP-43-stories.md, inline note in EP-43-S12
  - docs/ux/SCOPE-ANALYSIS.md §6 Q10
  - docs/ux/UX-DESIGN.md §12.2 Q-08
- **Note:** Until decided the whole count goes to the one seller (EP-26-S9).

#### OQ-X-34

- **Question:** G4: how is the karigar rating computed, over what period are loss % and days late measured (sum or average), and which staff or karigar sees any of it?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-16-karigar-master.md §17; docs/stories/EP-16-stories.md "Open questions affecting these stories" (EP-16-S8, S9, S10, S11, S12)
  - docs/epics/EP-19-order-copy-and-karigar-jobs.md §17; docs/stories/EP-19-stories.md "Open questions affecting these stories" (EP-19-S12)
  - docs/epics/EP-23-exact-match-gate-and-owner-clearance.md §17; docs/stories/EP-23-stories.md "Open questions affecting these stories" (EP-23-S13)
  - docs/epics/EP-32-owner-decisions-home.md §17; docs/stories/EP-32-stories.md "Open questions affecting these stories" (EP-32-S10)
  - docs/epics/EP-35-reports.md §17; docs/stories/EP-35-stories.md "Open questions affecting these stories" (EP-35-S8)
  - docs/stories/EP-16-stories.md, inline note in EP-16-S8, EP-16-S9, EP-16-S10, EP-16-S11, EP-16-S12
  - docs/stories/EP-19-stories.md, inline note in EP-19-S12
  - docs/stories/EP-23-stories.md, inline note in EP-23-S13
  - docs/stories/EP-32-stories.md, inline note in EP-32-S10
  - docs/stories/EP-35-stories.md, inline note in EP-35-S8
  - docs/epics/README.md "Gaps found" table
  - docs/followups.md FU-029
  - docs/setup/karigars.md
- **Note:** Built: loss, days late and the last six gaps from interim sources; `rating` is never returned. The EP-19 plan states "G4: no rating".

#### OQ-X-35

- **Question:** G5: what ageing threshold marks stock as "sitting too long", and is it one number?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-13-shop-settings.md §17; docs/stories/EP-13-stories.md "Open questions affecting these stories" (EP-13-S8)
  - docs/epics/EP-22-stock-and-piece-lifecycle.md §17; docs/stories/EP-22-stories.md "Open questions affecting these stories" (EP-22-S5)
  - docs/epics/EP-32-owner-decisions-home.md §17; docs/stories/EP-32-stories.md "Open questions affecting these stories" (EP-32-S11)
  - docs/epics/EP-35-reports.md §17; docs/stories/EP-35-stories.md "Open questions affecting these stories" (EP-35-S7)
  - docs/stories/EP-13-stories.md, inline note in EP-13-S8
  - docs/stories/EP-27-stories.md, inline note in EP-27-S9
  - docs/stories/EP-34-stories.md, inline note in EP-34-S15
  - docs/stories/EP-35-stories.md, inline note in EP-35-S7
  - docs/stories/EP-32-stories.md, inline note in EP-32-S11
  - docs/setup/settings.md
  - docs/followups.md FU-057
- **Answer:** One whole number of days for all pieces (`ageingThresholdDays`), empty (null) until the owner sets it, with no hidden default. The ageing alert shows nothing while it is null.
- **Decided by / when:** Owner, 2026-11-28
- **Decided in:** `docs/setup/settings.md`; docs/epics/EP-13-shop-settings.md §17
- **Note:** EP-22, EP-32 and EP-35 still list G5 as open. EP-35-S7 uses a 90-day boundary from mockup 08 until the owner sets the number.

#### OQ-X-36

- **Question:** G7: how is a known customer matched to a lead (exact or normalised phone, by phone, name or both, and what if two records match)?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-28-leads-manual-intake-and-inbox.md §17; docs/stories/EP-28-stories.md "Open questions affecting these stories" (EP-28-S5; EP-28-S5)
  - docs/epics/EP-29-leads-automatic-po-intake.md §17; docs/stories/EP-29-stories.md "Open questions affecting these stories" (EP-29-S7)
  - docs/stories/EP-28-stories.md, inline note in EP-28-S5
  - docs/stories/EP-29-stories.md, inline note in EP-29-S7
  - .agents/tasks/jewelops---jewellery-enterprise-suite-ep28-leads/plan.md "Decisions this plan follows"
  - docs/followups.md FU-040(3)
- **Answer:** By phone only, using the normalised phone (EP-17 `normaliseCustomerPhone`); the prototype name match is removed. One phone per customer, so two matches cannot happen.
- **Decided by / when:** User, accepted recommendations 2026-12 (EP-28 plan)
- **Decided in:** `.agents/tasks/jewelops---jewellery-enterprise-suite-ep28-leads/plan.md`
- **Note:** EP-28 and EP-29 epics still list this as open.

#### OQ-X-37

- **Question:** G7: when a lead's phone matches a customer but the name differs, which wins and who confirms the match?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-17-customer-master.md §17; docs/stories/EP-17-stories.md "Open questions affecting these stories" (EP-17-S10)
  - docs/stories/EP-17-stories.md, inline note in EP-17-S10
  - docs/followups.md FU-040(3)
- **Note:** Listed as an owner decision still to make.

#### OQ-X-38

- **Question:** G9: should a public catalogue link exist (signed out), how long does it last, and what may it show (photos, prices)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-09-file-storage.md §17; docs/stories/EP-09-stories.md "Open questions affecting these stories" (EP-09-S5, S6)
  - docs/epics/EP-34-broadcast-and-catalogue-share.md §17; docs/stories/EP-34-stories.md "Open questions affecting these stories" (EP-34-S1, S6, S14a, S14b)
  - docs/epics/EP-39-security-and-data-protection.md §17; docs/stories/EP-39-stories.md "Open questions affecting these stories" (EP-39-S14)
  - docs/stories/EP-34-stories.md, inline note in EP-34-S1, EP-34-S6, EP-34-S14a, EP-34-S14b
  - docs/stories/EP-39-stories.md, inline note in EP-39-S14
  - docs/MOCKUP-COVERAGE.md (G9)
  - docs/setup/files.md "Open items"
  - .agents/tasks/ep39-security/plan.md (S14 not started)
- **Note:** EP-34 S14a and S14b ship only if the answer is yes; EP-39-S14 is not started.

#### OQ-X-39

- **Question:** G10: which stored weight unit (0.0001 g, or finer) so the half-step ceiling is exact, and how is 0.00065 g displayed?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-02-database-and-data-model.md §17; docs/stories/EP-02-stories.md "Open questions affecting these stories" (EP-02-S2, S4, S6)
  - docs/epics/EP-14-scale-registry.md §17; docs/stories/EP-14-stories.md "Open questions affecting these stories" (EP-14-S1, S10)
  - docs/epics/EP-18-metal-pool-ledger.md §17; docs/stories/EP-18-stories.md "Open questions affecting these stories" (EP-18-S1)
  - docs/epics/EP-23-exact-match-gate-and-owner-clearance.md §17; docs/stories/EP-23-stories.md "Open questions affecting these stories" (EP-23-S1, S2, S3, S5)
  - docs/epics/EP-36-scale-and-printer-hardware.md §17; docs/stories/EP-36-stories.md "Open questions affecting these stories" (EP-36-S2, S4, S6)
  - docs/epics/EP-40-automated-testing.md §17; docs/stories/EP-40-stories.md "Open questions affecting these stories" (EP-40-S2, S3)
  - docs/stories/EP-02-stories.md, inline note in EP-02-S2
  - docs/stories/EP-18-stories.md, inline note in EP-18-S1
  - docs/stories/EP-19-stories.md, inline note in EP-19-S1
  - docs/stories/EP-23-stories.md, inline note in EP-23-S1, EP-23-S2, EP-23-S3, EP-23-S5
  - docs/stories/EP-36-stories.md, inline note in EP-36-S2, EP-36-S4
  - docs/stories/EP-40-stories.md, inline note in EP-40-S2, EP-40-S3
  - docs/stories/EP-41-stories.md, inline note in EP-41-S5
  - docs/epics/README.md "Gaps found" table
  - docs/followups.md FU-055 (closed), FU-045(7)
  - .agents/tasks/ep14-scale-registry/review.md "Update after the user's decision (2026-12-01)"
- **Answer:** Stored weights stay integers of 0.0001 g. The ceiling is a whole count of 0.00005 g half-steps (sum of the readability units of every weighing); a gap is within it when 2 × |gap units| ≤ that count. The ceiling is shown exactly (four decimals if the count is even, a fifth only for a half-step, "0.00065 g"), not rounded to mockup 14's "0.0007 g".
- **Decided by / when:** User, 2026-12-01 (first given 2026-11-29)
- **Decided in:** `docs/setup/scales.md`; `docs/setup/database.md`; docs/epics/EP-14-scale-registry.md §17; docs/epics/EP-23-exact-match-gate-and-owner-clearance.md §17; docs/epics/EP-40-automated-testing.md §17
- **Note:** EP-18, EP-36 and the EP-02, EP-14, EP-23, EP-40 stories still list G10 as open.

#### OQ-X-40

- **Question:** G11: which list of prototype assertions is authoritative (88 in PRODUCTION-SCOPE, 72 in review.md)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-40-automated-testing.md §17; docs/stories/EP-40-stories.md "Open questions affecting these stories" (EP-40-S3, S4)
  - docs/stories/EP-40-stories.md, inline note in EP-40-S3, EP-40-S4
  - docs/epics/README.md "Gaps found" table
  - docs/followups.md FU-023
  - .agents/tasks/ep40-testing/plan.md ("Open owner decisions that stay open")
- **Note:** The recorded match cases are covered either way.

#### OQ-X-41

- **Question:** G12: who may change which setting (and the guards on setSetting, onboardCustomer, sendWishes, sendBroadcast)?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-05-users-roles-and-permissions.md §17; docs/stories/EP-05-stories.md "Open questions affecting these stories" (EP-05-S1)
  - docs/epics/EP-11-notifications-engine.md §17; docs/stories/EP-11-stories.md "Open questions affecting these stories" (EP-11-S9)
  - docs/epics/EP-13-shop-settings.md §17; docs/stories/EP-13-stories.md "Open questions affecting these stories" (EP-13-S2, S7, S13)
  - docs/epics/EP-33-wishes.md §17; docs/stories/EP-33-stories.md "Open questions affecting these stories" (EP-33-S9, S13)
  - docs/stories/EP-05-stories.md, inline note in EP-05-S1
  - docs/stories/EP-06-stories.md, inline note in EP-06-S8
  - docs/stories/EP-13-stories.md, inline note in EP-13-S2, EP-13-S7, EP-13-S13
  - docs/stories/EP-33-stories.md, inline note in EP-33-S9, EP-33-S13
  - docs/setup/settings.md
  - docs/epics/README.md "Gaps found" table
- **Answer:** The owner only, for every setting key (including notification channels, late-lead audience and auto-send wishes). Staff and karigars get "Only the owner can change the shop rules.". `onboardCustomer`, `sendWishes` and `sendBroadcast` keep the staff-and-owner entries from mockup 11.
- **Decided by / when:** Owner, 2026-11-28 (EP-11 plan #7 agrees)
- **Decided in:** `docs/setup/settings.md`; docs/epics/EP-13-shop-settings.md §17
- **Note:** The matrix entries for the three non-settings operations are the mockup 11 reading, not a separate owner answer.

#### OQ-X-42

- **Question:** G12 (pricing): is the pricing switch audited, and does the dev `PricingToggle` go?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-39-security-and-data-protection.md §17; docs/stories/EP-39-stories.md "Open questions affecting these stories" (EP-39-S11)
  - docs/epics/EP-42-pricing.md §17; docs/stories/EP-42-stories.md "Open questions affecting these stories" (EP-42-S2, S3)
  - docs/stories/EP-39-stories.md, inline note in EP-39-S11
  - docs/stories/EP-42-stories.md, inline note in EP-42-S2, EP-42-S3
  - docs/stories/EP-13-stories.md EP-13-S9
  - docs/followups.md FU-037 (closed)
- **Answer:** Yes to both. `pricingEnabled` is owner-only and writes a `setting_changed` audit entry; the AppShell dev switch is removed from production builds (EP-13-S9 Done, EP-08-S19).
- **Decided by / when:** Owner (G12) and EP-13 build
- **Decided in:** docs/stories/EP-13-stories.md EP-13-S9

#### OQ-X-43

- **Question:** G13: should a stock-out record the customer, so that customer history, spend and "bought in last 6 months" have a live source?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-17-customer-master.md §17; docs/stories/EP-17-stories.md "Open questions affecting these stories" (EP-17-S9)
  - docs/epics/EP-26-stock-out.md §17; docs/stories/EP-26-stories.md "Open questions affecting these stories" (EP-17)
  - docs/epics/EP-34-broadcast-and-catalogue-share.md §17; docs/stories/EP-34-stories.md "Open questions affecting these stories" (EP-34-S2)
  - docs/epics/EP-41-launch-and-data-migration.md §17; docs/stories/EP-41-stories.md "Open questions affecting these stories" (EP-41-S3)
  - docs/epics/EP-42-pricing.md §17; docs/stories/EP-42-stories.md "Open questions affecting these stories" (EP-42-S13)
  - docs/stories/EP-02-stories.md, inline note in EP-02-S4, EP-02-S10
  - docs/stories/EP-26-stories.md, inline note in EP-26-S1, EP-26-S7
  - docs/stories/EP-31-stories.md, inline note in EP-31-S9
  - docs/stories/EP-34-stories.md, inline note in EP-34-S2
  - docs/stories/EP-42-stories.md, inline note in EP-42-S13
  - docs/epics/README.md "Gaps found" table
  - docs/followups.md FU-036 (closed)
- **Answer:** Yes. A stock-out may name a customer; a sale for a lead must (the lead's or one picked at the sale). It stores `stock_outs.customer_id` and writes one `customer_history` row per piece. Spend stays out while pricing is off.
- **Decided by / when:** Owner, lead-sell-from-stock review (recommendation 4 accepted)
- **Decided in:** .agents/tasks/lead-sell-from-stock/report.md §9; docs/setup/stock-out.md "A sale for a lead"
- **Note:** Nothing writes `customer_history` after the seed. EP-26 should decide the link (sale, lead or stock-out). EP-26-S1 holds only a nullable customer socket.

#### OQ-X-44

- **Question:** G14: can one hand-over carry several jobs (instead of one job per parcel)?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-02-database-and-data-model.md §17; docs/stories/EP-02-stories.md "Open questions affecting these stories" (EP-02-S6, S8)
  - docs/epics/EP-19-order-copy-and-karigar-jobs.md §17; docs/stories/EP-19-stories.md "Open questions affecting these stories" (EP-19-S5, S6, S12)
  - docs/epics/EP-20-karigar-portal-pwa.md §17; docs/stories/EP-20-stories.md "Open questions affecting these stories" (EP-20-S6, S13)
  - docs/epics/EP-21-parcel-intake-and-tagging.md §17; docs/stories/EP-21-stories.md "Open questions affecting these stories" (EP-21-S2, S4)
  - docs/stories/EP-19-stories.md, inline note in EP-19-S5, EP-19-S6, EP-19-S12
  - docs/stories/EP-20-stories.md, inline note in EP-20-S6, EP-20-S13
  - docs/stories/EP-23-stories.md, inline note in EP-23-S8
  - .agents/tasks/ep20-karigar-portal/plan.md "User answers" (#1)
  - .agents/tasks/ep21-parcel-tagging/plan.md
  - .agents/tasks/jewelops-ep15-ep19/ep19/plan.md
  - docs/setup/database.md
- **Answer:** Not yet. One job per hand-over. EP-20-S13 is not built; `parcels.job_id` stays nullable so a link table can be added later.
- **Decided by / when:** User, EP-20 planning
- **Decided in:** `.agents/tasks/ep20-karigar-portal/plan.md`
- **Note:** The epic and story §17 lists were not updated with the answer.

#### OQ-X-45

- **Question:** G15: is a per-tray stop and partial release in scope, and how are trays linked to pieces?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-21-parcel-intake-and-tagging.md §17; docs/stories/EP-21-stories.md "Open questions affecting these stories" (EP-21-S1, S3, S13)
  - docs/epics/EP-23-exact-match-gate-and-owner-clearance.md §17; docs/stories/EP-23-stories.md "Open questions affecting these stories" (EP-23-S14)
  - docs/stories/EP-21-stories.md, inline note in EP-21-S1, EP-21-S3, EP-21-S13
  - docs/stories/EP-23-stories.md, inline note in EP-23-S14
  - docs/stories/EP-35-stories.md, inline note in EP-35-S10
  - .agents/tasks/ep21-parcel-tagging/plan.md (FU-EP21-01)
- **Note:** EP-21 builds only a nullable tray link on pieces; "the user has not confirmed it". A stop freezes the whole parcel until decided.

#### OQ-X-46

- **Question:** G16: are bench voice notes ("Type or speak") in scope, and who may play stored audio?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-09-file-storage.md §17; docs/stories/EP-09-stories.md "Open questions affecting these stories" (EP-09-S10)
  - docs/epics/EP-20-karigar-portal-pwa.md §17; docs/stories/EP-20-stories.md "Open questions affecting these stories" (EP-20-S10b)
  - docs/stories/EP-09-stories.md, inline note in EP-09-S10
  - docs/stories/EP-20-stories.md, inline note in EP-20-S10b
  - .agents/tasks/ep20-karigar-portal/plan.md "User answers" (#2)
  - docs/setup/files.md "Open items"
- **Answer:** Not yet. EP-20-S10b is not built (status stays Not started).
- **Decided by / when:** User, EP-20 planning
- **Decided in:** `.agents/tasks/ep20-karigar-portal/plan.md`
- **Note:** docs/setup/files.md and the EP-09 stories still list G16 as open.

#### OQ-X-47

- **Question:** G17: is broadcast scheduling in scope, and are delivered, opened and replied counts tracked per recipient (and stored in EP-12 or EP-34)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-10-background-jobs.md §17; docs/stories/EP-10-stories.md "Open questions affecting these stories" (EP-10-S1)
  - docs/epics/EP-12-whatsapp-integration.md §17; docs/stories/EP-12-stories.md "Open questions affecting these stories" (EP-12-S7, S9)
  - docs/epics/EP-34-broadcast-and-catalogue-share.md §17; docs/stories/EP-34-stories.md "Open questions affecting these stories" (EP-34-S1, S9, S10, S11)
  - docs/stories/EP-12-stories.md, inline note in EP-12-S7, EP-12-S9
  - docs/stories/EP-29-stories.md, inline note in EP-29-S11
  - docs/stories/EP-34-stories.md, inline note in EP-34-S1, EP-34-S9, EP-34-S10, EP-34-S11
  - docs/stories/EP-35-stories.md, inline note in EP-35-S11
  - .agents/tasks/ep12-whatsapp/plan.md (per-message status only)
  - .agents/tasks/ep10-jobs/pr-body.md "Other open items"
- **Note:** Built: EP-12 stores per-message status only; scheduled broadcasts are not a job.

#### OQ-X-48

- **Question:** G18: may the owner switch off the edit token (`requireEditToken`) although PRODUCTION-SCOPE §5 requires tokens?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-13-shop-settings.md §17; docs/stories/EP-13-stories.md "Open questions affecting these stories" (EP-13-S10)
  - docs/epics/EP-25-edit-proposals.md §17; docs/stories/EP-25-stories.md "Open questions affecting these stories" (EP-25-S5, EP-25-S7)
  - docs/epics/EP-32-owner-decisions-home.md §17; docs/stories/EP-32-stories.md "Open questions affecting these stories" (EP-32-S8)
  - docs/stories/EP-13-stories.md, inline note in EP-13-S10
  - docs/stories/EP-25-stories.md, inline note in EP-25-S5, EP-25-S7
  - docs/stories/EP-32-stories.md, inline note in EP-32-S8
  - docs/setup/settings.md
  - docs/ux/UX-DESIGN.md §12.2 Q-01
  - docs/followups.md FU-058
- **Answer:** Yes. The owner may switch the edit code off (`requireEditToken` true or false); the change is audited.
- **Decided by / when:** Owner, 2026-11-28
- **Decided in:** `docs/setup/settings.md`; docs/epics/EP-13-shop-settings.md §17
- **Note:** EP-25 and EP-32 still list G18 as open. EP-25 must read the server setting inside the apply operation (FU-058).

#### OQ-X-49

- **Question:** G19: which customer groups exist, and are they a fixed list or a reference list (VIP Bridal, High net worth, Regular, Wholesale versus Festive collector, Collectors, "Bought in last 6 months")?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-15-reference-data.md §17; docs/stories/EP-15-stories.md "Open questions affecting these stories" (EP-15-S1)
  - docs/epics/EP-17-customer-master.md §17; docs/stories/EP-17-stories.md "Open questions affecting these stories" (EP-17-S1, S3, S5, S8)
  - docs/epics/EP-34-broadcast-and-catalogue-share.md §17; docs/stories/EP-34-stories.md "Open questions affecting these stories" (EP-34-S2, S3)
  - docs/stories/EP-17-stories.md, inline note in EP-17-S1, EP-17-S3, EP-17-S5, EP-17-S8
  - docs/stories/EP-34-stories.md, inline note in EP-34-S2, EP-34-S3
  - docs/followups.md FU-040(4)
- **Note:** Built: the four groups are fixed in `CUSTOMER_GROUPS`.

#### OQ-X-50

- **Question:** G20: who is "Priya (Manager)" when only three roles exist, how many sender numbers are there, and is a sender identity tied to a user?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-12-whatsapp-integration.md §17; docs/stories/EP-12-stories.md "Open questions affecting these stories" (EP-12-S1, S3)
  - docs/epics/EP-33-wishes.md §17; docs/stories/EP-33-stories.md "Open questions affecting these stories" (EP-33-S1, S7)
  - docs/stories/EP-12-stories.md, inline note in EP-12-S1
  - docs/stories/EP-33-stories.md, inline note in EP-33-S1, EP-33-S7
  - docs/ux/UX-DESIGN.md assumption A-08
  - .agents/tasks/ep12-whatsapp/plan.md
- **Note:** Built: a `WHATSAPP_SENDERS` configuration list of any length; no role rule. The UX design assumes a staff user, not a fourth role.

#### OQ-X-51

- **Question:** G21: who owns the notification centre screen and its route id, and is the owner's Decisions page that centre?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-11-notifications-engine.md §17; docs/stories/EP-11-stories.md "Open questions affecting these stories" (EP-11-S4, S8, S10, S11)
  - docs/epics/EP-31-staff-today-home.md §17; docs/stories/EP-31-stories.md "Open questions affecting these stories" (EP-31-S1, S11)
  - docs/epics/EP-32-owner-decisions-home.md §17; docs/stories/EP-32-stories.md "Open questions affecting these stories" (EP-32-S12)
  - docs/stories/EP-11-stories.md, inline note in EP-11-S10, EP-11-S11
  - docs/stories/EP-32-stories.md, inline note in EP-32-S12
  - docs/followups.md FU-051
  - docs/setup/notifications.md
- **Note:** Current reading: EP-11 builds the operations only; the screen waits for a screen epic.

#### OQ-X-52

- **Question:** G22: how does a DPDP deletion request apply to append-only audit entries that already hold a customer's name or phone?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-06-audit-log.md §17; docs/stories/EP-06-stories.md "Open questions affecting these stories" (EP-06-S1, S3)
  - docs/epics/EP-17-customer-master.md §17; docs/stories/EP-17-stories.md "Open questions affecting these stories" (EP-17-S13, S14)
  - docs/epics/EP-24-stop-the-line.md §17; docs/stories/EP-24-stories.md "Open questions affecting these stories" (EP-24-S1, EP-24-S13)
  - docs/epics/EP-39-security-and-data-protection.md §17; docs/stories/EP-39-stories.md "Open questions affecting these stories" (EP-39-S9)
  - docs/stories/EP-17-stories.md, inline note in EP-17-S13, EP-17-S14
  - docs/stories/EP-39-stories.md, inline note in EP-39-S9
  - docs/followups.md FU-038
  - .agents/tasks/ep39-security/plan.md (plan default, FU-107)
- **Note:** Plan default, not a decision: earlier entries are never touched and new entries hold no personal values.

#### OQ-X-53

- **Question:** G24: is EP-35 Reports part of the EP-41 launch ("All above") or delivered after launch as M8?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-35-reports.md §17; docs/stories/EP-35-stories.md "Open questions affecting these stories" (EP-35-S1)
  - docs/epics/EP-41-launch-and-data-migration.md §17; docs/stories/EP-41-stories.md "Open questions affecting these stories" (EP-41-S12, S13)
  - docs/stories/EP-35-stories.md, inline note in EP-35-S1
  - docs/stories/EP-41-stories.md, inline note in EP-41-S12, EP-41-S13
  - docs/epics/README.md "Gaps found" table (G24)
- **Note:** Owner of PRODUCTION-SCOPE to decide.

#### OQ-X-54

- **Question:** G24: does "EP-03 onwards" for EP-40 include EP-41 to EP-43?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-40-automated-testing.md §17; docs/stories/EP-40-stories.md "Open questions affecting these stories" (EP-40-S13)
  - docs/stories/EP-40-stories.md, inline note in EP-40-S13
  - docs/epics/README.md "Gaps found" table (G24)
- **Note:** Read as EP-03 to EP-39 until answered.

#### OQ-X-55

- **Question:** G25: when does an unworked lead become "Lost or expired", and is that automatic?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-28-leads-manual-intake-and-inbox.md §17; docs/stories/EP-28-stories.md "Open questions affecting these stories" (EP-28-S1, S12)
  - docs/stories/EP-28-stories.md, inline note in EP-28-S1, EP-28-S12
  - .agents/tasks/jewelops---jewellery-enterprise-suite-ep28-leads/plan.md
- **Answer:** No automatic expiry. EP-28-S12 is deferred; no job and no `expired` state.
- **Decided by / when:** User, brief / recommendations accepted 2026-12
- **Decided in:** `.agents/tasks/jewelops---jewellery-enterprise-suite-ep28-leads/plan.md`

#### OQ-X-56

- **Question:** G26: is "Setting changed" accepted into the live event catalogue?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-13-shop-settings.md §17; docs/stories/EP-13-stories.md "Open questions affecting these stories" (EP-13-S4 to S11, S13, S14)
  - docs/stories/EP-13-stories.md, inline note in EP-13-S14
  - docs/setup/settings.md
- **Answer:** Accepted: topic `settings.changed`, entity `setting`, delivered to staff and owner.
- **Decided by / when:** Owner, 2026-11-28
- **Decided in:** `docs/setup/settings.md`

#### OQ-X-57

- **Question:** G26: are the other proposed events ("Parcel released into stock", "Problem raised", "Problem cleared", "Scrap requested", "Piece scrapped", "Job passed its agreed date", "Gold rate changed", a lead-state event) added to the catalogue?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-07-live-channel.md §17; docs/stories/EP-07-stories.md "Open questions affecting these stories" (EP-07-S9, S11)
  - docs/epics/EP-10-background-jobs.md §17; docs/stories/EP-10-stories.md "Open questions affecting these stories" (EP-10-S7)
  - docs/epics/EP-24-stop-the-line.md §17; docs/stories/EP-24-stories.md "Open questions affecting these stories" (EP-24-S4, EP-24-S5, EP-24-S11, EP-24-S12)
  - docs/epics/EP-27-scrap.md §17; docs/stories/EP-27-stories.md "Open questions affecting these stories" (EP-27-S10)
  - docs/epics/EP-42-pricing.md §17; docs/stories/EP-42-stories.md "Open questions affecting these stories" (EP-42-S15)
  - docs/stories/EP-07-stories.md, inline note in EP-07-S11
  - docs/stories/EP-10-stories.md, inline note in EP-10-S7
  - docs/stories/EP-11-stories.md, inline note in EP-11-S8
  - docs/stories/EP-27-stories.md, inline note in EP-27-S10
  - docs/stories/EP-28-stories.md, inline note in EP-28-S13
  - docs/stories/EP-40-stories.md, inline note in EP-40-S9
  - docs/stories/EP-42-stories.md, inline note in EP-42-S15
  - docs/epics/README.md "Gaps found" table (G26)
  - docs/followups.md FU-025
- **Note:** Only "Setting changed" and `user.list_changed` have been added so far.

#### OQ-X-58

- **Question:** G1: is there an epic for the front-end production foundation?
- **Status:** Answered
- **Sources:**
  - docs/epics/README.md "Gaps found" table (G1)
  - .agents/tasks/jgd-epics-g1-g2-2026-11-13/coder-notes.md
- **Answer:** Yes. It became EP-08 Front-end production foundation.
- **Decided by / when:** Owner decision recorded 2026-11-13
- **Decided in:** docs/epics/README.md "Gaps found" table; `.agents/tasks/jgd-epics-g1-g2-2026-11-13/coder-notes.md`

#### OQ-X-59

- **Question:** G2: is localisation (Hindi, Tamil) part of v1?
- **Status:** Answered
- **Sources:**
  - docs/epics/README.md "Gaps found" table (G2)
  - .agents/tasks/jgd-epics-g1-g2-2026-11-13/coder-notes.md "Epics edited for English-only v1 (Decision 2)"
  - docs/ux/UX-REDESIGN-SPEC.md §7 Q4
- **Answer:** No. v1 is English only; localisation is deferred to EP-44.
- **Decided by / when:** Owner decision recorded 2026-11-13
- **Decided in:** docs/epics/README.md "Gaps found" table; `docs/epics/EP-44-localisation.md`

#### OQ-X-60

- **Question:** G6: do pieces get holds with a hold expiry (and the "Quotation expires today" card)?
- **Status:** Answered
- **Sources:**
  - docs/epics/README.md "Gaps found" table (G6)
  - .agents/tasks/jgd-epics-g1-g2-2026-11-13/coder-notes.md "Epics edited to drop holds (Decision 3)"
  - docs/ux/UX-REDESIGN-SPEC.md §7 Q3
- **Answer:** No holds in v1. If the shop can sell a piece, nobody can hold it, so there is no hold expiry. The quotation card and the hold button on mockup 18 are out of scope.
- **Decided by / when:** Owner decision recorded 2026-11-13
- **Decided in:** docs/epics/README.md "Gaps found" table; docs/PRODUCTION-SCOPE.md §6 Later notes

#### OQ-X-61

- **Question:** UX-SPEC §7 Q5: may the owner approve an edit-code request by replying on WhatsApp instead of opening the app?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-12-whatsapp-integration.md §17; docs/stories/EP-12-stories.md "Open questions affecting these stories" (EP-12-S7)
  - docs/epics/EP-25-edit-proposals.md §17; docs/stories/EP-25-stories.md "Open questions affecting these stories" (EP-25-S5, EP-25-S7)
  - docs/stories/EP-25-stories.md, inline note in EP-25-S5, EP-25-S7
  - docs/ux/UX-REDESIGN-SPEC.md §7 Q5
  - .agents/tasks/ep12-whatsapp/plan.md ("Out of scope")
- **Note:** The confirmed flow (D4 record) has the owner enter the code in the app, which implies no reply approval, but no record answers the question explicitly. Nothing is built.

## S

### Product scope and UX documents (SCOPE-ANALYSIS, UX-REDESIGN-SPEC, UX-DESIGN)

#### OQ-S-01

- **Question:** SCOPE-ANALYSIS Q1: does the QC manager role really disappear?
- **Status:** Answered
- **Sources:**
  - docs/ux/SCOPE-ANALYSIS.md §6 item 1
- **Answer:** Yes. Three roles only: owner, staff, karigar. Checking is a stage in the staff flow; the owner is the sole verifier.
- **Decided by / when:** Owner, 1 November 2026
- **Decided in:** docs/ux/SCOPE-ANALYSIS.md §6

#### OQ-S-02

- **Question:** SCOPE-ANALYSIS Q2: what is the "carecard"?
- **Status:** Answered
- **Sources:**
  - docs/ux/SCOPE-ANALYSIS.md §6 item 2, Appendix H, Appendix I
- **Answer:** A speech-to-text slip for "karigar". There is no third party and no new entity.
- **Decided by / when:** Owner, 1 November 2026
- **Decided in:** docs/ux/SCOPE-ANALYSIS.md Appendix I

#### OQ-S-03

- **Question:** SCOPE-ANALYSIS Q3: does the owner verify every parcel, or only mismatched ones?
- **Status:** Answered
- **Sources:**
  - docs/ux/SCOPE-ANALYSIS.md §6 item 3, Appendix B
- **Answer:** Only mismatched ones. A parcel whose weights agree is released by the staff member who tagged it; the owner is pulled in for a mismatch, a raised problem, an edit proposal or a scrap.
- **Decided by / when:** Owner, 1 November 2026
- **Decided in:** docs/ux/SCOPE-ANALYSIS.md Appendix B

#### OQ-S-04

- **Question:** SCOPE-ANALYSIS Q4: who applies an approved edit?
- **Status:** Answered
- **Sources:**
  - docs/ux/SCOPE-ANALYSIS.md §6 item 4, Appendix B
- **Answer:** The owner. Staff describe the change; the owner receives the token on WhatsApp and presses apply.
- **Decided by / when:** Owner, 1 November 2026
- **Decided in:** docs/ux/SCOPE-ANALYSIS.md Appendix B; docs/decisions/D4-sign-in.md "What stays on WhatsApp"

#### OQ-S-05

- **Question:** SCOPE-ANALYSIS Q6: what is a scrap sale?
- **Status:** Answered
- **Sources:**
  - docs/ux/SCOPE-ANALYSIS.md §6 item 6, Appendix B
- **Answer:** Marking an in-house piece as scrap and reusing the metal. Not a sale to a refiner and not old gold taken in from a customer.
- **Decided by / when:** Owner, 1 November 2026
- **Decided in:** docs/ux/SCOPE-ANALYSIS.md Appendix B
- **Note:** Three sub-questions remain open (see the cross-cutting App. B entries).

#### OQ-S-06

- **Question:** SCOPE-ANALYSIS Q8: is a lead created automatically from a parsed PO and then reviewed, or confirmed before it exists?
- **Status:** Answered
- **Sources:**
  - docs/ux/SCOPE-ANALYSIS.md §6 item 8, Appendix H
- **Answer:** Created automatically in a "needs a glance" state and reviewed by staff.
- **Decided by / when:** Owner, 1 November 2026
- **Decided in:** docs/ux/SCOPE-ANALYSIS.md Appendix H

#### OQ-S-07

- **Question:** SCOPE-ANALYSIS Q9: do the "two major points of contact under the owner" mean two contacts per customer household, or two sender identities?
- **Status:** Unanswered
- **Sources:**
  - docs/ux/SCOPE-ANALYSIS.md §6 item 9
  - docs/ux/UX-DESIGN.md assumption A-08
- **Note:** The design assumes two sender identities (staff users). Gap G20 carries the open part.

#### OQ-S-08

- **Question:** SCOPE-ANALYSIS Appendix F: without money, does the owner still want a customer directory?
- **Status:** Answered
- **Sources:**
  - docs/ux/SCOPE-ANALYSIS.md Appendix F ("One question")
  - docs/ux/SCOPE-ANALYSIS.md Appendix G
- **Answer:** Yes. Money is deferred, not excluded: fields stay, hidden behind the pricing switch; customers stay in the system.
- **Decided by / when:** Owner, 1 November 2026
- **Decided in:** docs/ux/SCOPE-ANALYSIS.md Appendix G

#### OQ-S-09

- **Question:** UX-REDESIGN-SPEC §7 Q2: who may release a parcel inside the 20-100 mg band, staff or QC only?
- **Status:** Answered
- **Sources:**
  - docs/ux/UX-REDESIGN-SPEC.md §7 Q2
  - docs/ux/SCOPE-ANALYSIS.md Appendices D and E
- **Answer:** Superseded. There is no band: staff release an exact match; an owner decides a mismatch. The one open case is Q5d (cross-cutting).
- **Decided by / when:** Owner, 1 November 2026 (Appendix D/E)
- **Decided in:** docs/ux/SCOPE-ANALYSIS.md Appendix D, E

#### OQ-S-10

- **Question:** UX-REDESIGN-SPEC §7 Q1: does the 22K gold rate come from a feed, or does a manager set it each morning?
- **Status:** Unanswered
- **Sources:**
  - docs/ux/UX-REDESIGN-SPEC.md §7 Q1
  - docs/epics/EP-42-pricing.md §17
- **Note:** Same as the EP-42 rate-source question; pricing is deferred.

#### OQ-S-11

- **Question:** UX-DESIGN §12.2 Q-06: does the karigar phone get a push notification, or only the live list?
- **Status:** Unanswered
- **Sources:**
  - docs/ux/UX-DESIGN.md §12.2 Q-06
  - docs/ux/stitch_ux_design_system_builder/ux_design_90b98e.md §12.2 (copy)
- **Note:** Related stories: EP-20-S11, EP-11-S8. EP-11 delivers app, email and WhatsApp only.

#### OQ-S-12

- **Question:** UX-DESIGN §12.2 Q-09: does the owner want report and audit views on a phone at all?
- **Status:** Unanswered
- **Sources:**
  - docs/ux/UX-DESIGN.md §12.2 Q-09
  - docs/ux/UX-DESIGN.md assumption A-06
- **Note:** Affects mobile layouts SCR-51, SCR-58, SCR-59.

#### OQ-S-13

- **Question:** UX-DESIGN §12.2 Q-10: when a parcel has no job (EP-21-S4), who is named as the maker: a karigar picked by staff, or "walk-in"?
- **Status:** Unanswered
- **Sources:**
  - docs/ux/UX-DESIGN.md §12.2 Q-10
- **Note:** Blocks SCR-28.

#### OQ-S-14

- **Question:** UX-DESIGN §12.2 Q-07: what label size and layout does the printer use?
- **Status:** Unanswered
- **Sources:**
  - docs/ux/UX-DESIGN.md §12.2 Q-07
- **Note:** Same as the EP-36 label question.

## EP01

### EP-01 Repository environments and ci

#### OQ-EP01-01

- **Question:** Which CI service is used?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-01-repository-environments-and-ci.md §17; docs/stories/EP-01-stories.md "Open questions affecting these stories" (EP-01-S7 to S13)
  - docs/stories/EP-01-stories.md, inline note in EP-01-S7
  - docs/setup/repository.md
  - .agents/tasks/ep01-monorepo-ci/report.md
- **Answer:** GitHub Actions (`.github/workflows/ci.yml`) with five checks: Lint, Typecheck, Test, Build, Secret scan.
- **Decided by / when:** Implementation (EP-01 build)
- **Decided in:** `docs/setup/repository.md`; `docs/setup/branch-protection.md`
- **Note:** The deploy-target half of the bullet is a separate entry.

#### OQ-EP01-02

- **Question:** Which deploy targets (compute service for the API, staging, production) are used?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-01-repository-environments-and-ci.md §17; docs/stories/EP-01-stories.md "Open questions affecting these stories" (EP-01-S7 to S13)
  - docs/stories/EP-01-stories.md, inline note in EP-01-S12, EP-01-S13
  - docs/stories/EP-02-stories.md, inline note in EP-02-S1
  - docs/followups.md FU-008, FU-020
  - .agents/tasks/ep01-monorepo-ci/report.md
- **Note:** Provider is decided (AWS) but the compute service is "chosen at deployment"; the deploy job is not built. How CI reaches the private network (EP-02-S1) is open with it.

#### OQ-EP01-03

- **Question:** Is AI Studio hosting kept for any environment, or replaced everywhere?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-01-repository-environments-and-ci.md §17; docs/stories/EP-01-stories.md "Open questions affecting these stories" (EP-01-S6)
  - docs/stories/EP-01-stories.md, inline note in EP-01-S6
- **Note:** D1 and D1a imply AWS hosting, but no record says AI Studio hosting is dropped.

#### OQ-EP01-04

- **Question:** Where does the product repository live?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-01-repository-environments-and-ci.md §17; docs/stories/EP-01-stories.md "Open questions affecting these stories" (EP-01-S1)
  - docs/stories/EP-01-stories.md, inline note in EP-01-S1
  - docs/setup/repository.md
- **Answer:** Its own GitHub repository, `prabhu0023/Goldsmith-ERP`, rooted at the project folder. The parent folder repository still lists the project as untracked.
- **Decided by / when:** EP-01 build (decision record)
- **Decided in:** `docs/setup/repository.md`

#### OQ-EP01-05

- **Question:** Does a preview deploy per branch help the team, or is staging enough?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-01-repository-environments-and-ci.md §17; docs/stories/EP-01-stories.md "Open questions affecting these stories" (EP-01-S12)
  - docs/stories/EP-01-stories.md, inline note in EP-01-S12
- **Note:** Deploy job not built.

## EP02

### EP-02 Database and data model

#### OQ-EP02-01

- **Question:** Is net gold stored on each record, or always derived from gross and stone weights?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-02-database-and-data-model.md §17; docs/stories/EP-02-stories.md "Open questions affecting these stories" (EP-02-S5, S6)
  - docs/stories/EP-02-stories.md, inline note in EP-02-S5
  - docs/setup/database.md
- **Answer:** Derived. Pieces store gross and stone (integers of 0.0001 g); net is computed in `shared`.
- **Decided by / when:** Implementation (EP-02 build)
- **Decided in:** `docs/setup/database.md`; docs/stories/EP-02-stories.md EP-02-S5

#### OQ-EP02-02

- **Question:** Are human-readable ids (BATCH-2026-044, LD-2026-…, KG-04) the primary key, or a display reference next to an internal key?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-02-database-and-data-model.md §17; docs/stories/EP-02-stories.md "Open questions affecting these stories" (EP-02-S3 to S13)
  - docs/stories/EP-02-stories.md, inline note in EP-02-S13
  - docs/stories/EP-03-stories.md, inline note in EP-03-S7
  - .agents/tasks/jewelops---jewellery-enterprise-suite-ep03-api-2026-11-21/plan.md "Decided open choices" (Id strategy)
  - docs/setup/database.md "Left open"
- **Answer:** Primary keys are database uuids and never leave the server. The API id is the per-shop human code, unique per shop, issued by `nextCode()` from `code_counters`.
- **Decided by / when:** Implementation (EP-03 plan)
- **Decided in:** `.agents/tasks/jewelops---jewellery-enterprise-suite-ep03-api-2026-11-21/plan.md`; `docs/setup/api.md`

#### OQ-EP02-03

- **Question:** Should `Customer.history` be derived from stock-outs or stored separately?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-02-database-and-data-model.md §17; docs/stories/EP-02-stories.md "Open questions affecting these stories" (EP-02-S4, S10)
  - docs/setup/database.md "Left open" (G13)
- **Answer:** Stored in its own table, `customer_history`, removable without changing `customers`.
- **Decided by / when:** Implementation (EP-02 build)
- **Decided in:** `docs/setup/database.md`
- **Note:** Where rows come from (the stock-out link) is still open: see G13.

#### OQ-EP02-04

- **Question:** Does StaffMember stay a separate table or merge into `users`?
- **Status:** Answered
- **Sources:**
  - docs/stories/EP-02-stories.md, inline note in EP-02-S4
  - .agents/tasks/ep05-users/plan.md
- **Answer:** Merged: staff are `users` rows with a per-shop `code`.
- **Decided by / when:** Implementation (EP-05 plan)
- **Decided in:** `.agents/tasks/ep05-users/plan.md`
- **Note:** Inferred from the EP-05 plan; no record names the question directly.

## EP03

### EP-03 Api foundation

#### OQ-EP03-01

- **Question:** Which contract format is used between web and api: shared TypeScript types only, or a schema that also validates at runtime?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-03-api-foundation.md §17; docs/stories/EP-03-stories.md "Open questions affecting these stories" (EP-03-S1, S2)
  - docs/stories/EP-03-stories.md, inline note in EP-03-S1, EP-03-S2
  - .agents/tasks/jewelops---jewellery-enterprise-suite-ep03-api-2026-11-21/plan.md
- **Answer:** Zod 4 schemas in `packages/shared`; one `defineOperation` gives both the type and the runtime validator.
- **Decided by / when:** Implementation (EP-03 plan)
- **Decided in:** `.agents/tasks/jewelops---jewellery-enterprise-suite-ep03-api-2026-11-21/plan.md`

#### OQ-EP03-02

- **Question:** How is the API versioned beyond the version string, and how does an old browser tab learn the contract changed (is it forced to reload)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-03-api-foundation.md §17; docs/stories/EP-03-stories.md "Open questions affecting these stories" (EP-03-S1)
  - docs/epics/EP-08-front-end-production-foundation.md §17; docs/stories/EP-08-stories.md "Open questions affecting these stories" (EP-03 open question)
  - docs/stories/EP-03-stories.md, inline note in EP-03-S1
  - .agents/tasks/jewelops---jewellery-enterprise-suite-ep03-api-2026-11-21/pr-body.md "Open items"
  - docs/setup/api.md
- **Note:** Only `GET /api/contract-version` returns a version string.

#### OQ-EP03-03

- **Question:** How long are idempotency keys kept?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-03-api-foundation.md §17; docs/stories/EP-03-stories.md "Open questions affecting these stories" (EP-03-S8)
  - docs/stories/EP-03-stories.md, inline note in EP-03-S8
  - .agents/tasks/jewelops---jewellery-enterprise-suite-ep03-api-2026-11-21/pr-body.md "Open items"
- **Note:** Built default 24 hours (`IDEMPOTENCY_RETENTION_HOURS`). Cleanup is not scheduled yet.

## EP04

### EP-04 Authentication

#### OQ-EP04-01

- **Question:** How long does a session last, and does it differ for the shop device, the owner and karigar phones?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-04-authentication.md §17; docs/stories/EP-04-stories.md "Open questions affecting these stories" (EP-04-S12)
  - docs/stories/EP-04-stories.md, inline note in EP-04-S12
  - docs/ux/UX-DESIGN.md §12.2 Q-05
  - .agents/tasks/jewelops---jewellery-enterprise-suite-ep04-auth-2026-11-21/pr-body.md "Open decisions met"
- **Note:** Built: one sliding idle lifetime `SESSION_IDLE_MINUTES`, default 720 (12 h), same for every role and device. Not an owner decision.

#### OQ-EP04-02

- **Question:** Does a successful password reset also clear an active lockout?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-04-authentication.md §17; docs/stories/EP-04-stories.md "Open questions affecting these stories" (EP-04-S7, S8)
  - docs/stories/EP-04-stories.md, inline note in EP-04-S7
  - packages/api/src/auth/password-reset.ts (comment)
  - .agents/tasks/jewelops---jewellery-enterprise-suite-ep04-auth-2026-11-21/pr-body.md
- **Note:** The epic proposes yes. The build adds no rule: a reset does not clear the lockout.

#### OQ-EP04-03

- **Question:** What happens when the owner loses access to both phone and email: who can recover the owner account?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-04-authentication.md §17; docs/stories/EP-04-stories.md "Open questions affecting these stories" (EP-04-S7)
- **Note:** No recovery path is defined.

#### OQ-EP04-04

- **Question:** How is the session presented (cookie or bearer token)?
- **Status:** Answered
- **Sources:**
  - docs/stories/EP-04-stories.md, inline note in EP-04-S5
  - .agents/tasks/jewelops---jewellery-enterprise-suite-ep04-auth-2026-11-21/plan.md "Design decisions"
- **Answer:** An HttpOnly, SameSite=Lax cookie `gs_session` (Secure outside development) with a random token; only its sha256 is stored.
- **Decided by / when:** Implementation (EP-04 plan)
- **Decided in:** `.agents/tasks/jewelops---jewellery-enterprise-suite-ep04-auth-2026-11-21/plan.md`; `docs/setup/api.md`

## EP05

### EP-05 Users roles and permissions

#### OQ-EP05-01

- **Question:** How is ownership handed over if the owner changes?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-05-users-roles-and-permissions.md §17; docs/stories/EP-05-stories.md "Open questions affecting these stories" (EP-05-S6, S9)
  - docs/stories/EP-05-stories.md, inline note in EP-05-S9
- **Note:** Not in v1. The last-owner guard refuses any change that removes the last active owner.

#### OQ-EP05-02

- **Question:** Is a karigar user linked to a Karigar record in one step with onboarding, or in two?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-05-users-roles-and-permissions.md §17; docs/stories/EP-05-stories.md "Open questions affecting these stories" (EP-05-S13)
  - docs/stories/EP-05-stories.md, inline note in EP-05-S13
  - docs/stories/EP-16-stories.md, inline note in EP-16-S6
  - .agents/tasks/ep16-karigar-master/plan.md
  - docs/followups.md FU-032
- **Answer:** Both exist on the server: `onboardKarigar` creates and links in one step; `linkKarigarAccount` links an existing user. The screen offers only create-and-link.
- **Decided by / when:** Implementation (EP-05 and EP-16 builds)
- **Decided in:** `.agents/tasks/ep16-karigar-master/plan.md`

#### OQ-EP05-03

- **Question:** Do existing sessions survive a phone or email change?
- **Status:** Unanswered
- **Sources:**
  - docs/stories/EP-05-stories.md, inline note in EP-05-S5
- **Note:** The story proposes yes (the password did not change). No owner answer recorded.

## EP06

### EP-06 Audit log

#### OQ-EP06-01

- **Question:** How long are audit entries kept?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-06-audit-log.md §17; docs/stories/EP-06-stories.md "Open questions affecting these stories" (EP-06-S1, S9)
- **Note:** No retention rule exists.

#### OQ-EP06-02

- **Question:** Are reads of the audit log themselves audited?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-06-audit-log.md §17; docs/stories/EP-06-stories.md "Open questions affecting these stories" (EP-06-S9, S10, S11)
  - docs/stories/EP-06-stories.md, inline note in EP-06-S9

#### OQ-EP06-03

- **Question:** Can the owner export the audit log, and in what format?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-06-audit-log.md §17; docs/stories/EP-06-stories.md "Open questions affecting these stories" (EP-06-S9)

#### OQ-EP06-04

- **Question:** Is tamper evidence (a hash chain) required, or are storage permissions enough?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-06-audit-log.md §17; docs/stories/EP-06-stories.md "Open questions affecting these stories" (EP-06-S1)
  - docs/stories/EP-06-stories.md, inline note in EP-06-S1
  - docs/followups.md FU-001 (closed)
- **Note:** Built: the api role has only SELECT and INSERT on `audit_entries`, plus triggers. No record decides on a hash chain.

#### OQ-EP06-05

- **Question:** Which new action kinds are named for the transitions not audited today?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-06-audit-log.md §17; docs/stories/EP-06-stories.md "Open questions affecting these stories" (EP-06-S7, S10)
  - docs/stories/EP-06-stories.md, inline note in EP-06-S7
  - docs/setup/audit.md
- **Note:** Working names are in use and may change by migration before launch.

#### OQ-EP06-06

- **Question:** Does EP-06-S2's "one audit entry per operation" mean exactly one (some operations also write `activation_link_sent` or `sessions_ended`)?
- **Status:** Unanswered
- **Sources:**
  - docs/followups.md FU-009
- **Note:** Decision assigned to EP-40.

## EP07

### EP-07 Live channel

#### OQ-EP07-01

- **Question:** What does presence mean: "has the parcel open", or "is tagging an item now"?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-07-live-channel.md §17; docs/stories/EP-07-stories.md "Open questions affecting these stories" (EP-07-S8)
  - docs/stories/EP-07-stories.md, inline note in EP-07-S8
  - docs/setup/live.md
- **Note:** Built: "has the parcel open" (heartbeat, 30 s timeout).

#### OQ-EP07-02

- **Question:** How long is the live replay buffer kept before a client must refetch everything?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-07-live-channel.md §17; docs/stories/EP-07-stories.md "Open questions affecting these stories" (EP-07-S7)
  - docs/stories/EP-07-stories.md, inline note in EP-07-S7
  - docs/followups.md FU-014
  - docs/setup/live.md
  - .agents/tasks/jewelops---jewellery-enterprise-suite-ep07-live-2026-11-22/plan.md
  - .agents/tasks/jewelops---jewellery-enterprise-suite-ep07-live-2026-11-22/pr-body.md
- **Note:** Built: 5 minutes, the story's test value. "Decide the length with the owner."

## EP08

### EP-08 Front end production foundation

#### OQ-EP08-01

- **Question:** How long may cached data be shown while reconnecting before the screen hides it?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-08-front-end-production-foundation.md §17; docs/stories/EP-08-stories.md "Open questions affecting these stories" (EP-08-S10)
  - docs/stories/EP-08-stories.md, inline note in EP-08-S10
  - .agents/tasks/ep08-frontend-finish/plan.md "Open questions checked"
- **Note:** Built: shown, marked possibly out of date, with no time limit.

#### OQ-EP08-02

- **Question:** After how long without a response does a loading state turn into a read error?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-08-front-end-production-foundation.md §17; docs/stories/EP-08-stories.md "Open questions affecting these stories" (EP-08-S3, S4)
  - docs/stories/EP-08-stories.md, inline note in EP-08-S3, EP-08-S4
  - .agents/tasks/ep08-frontend/plan.md (D-F)
  - .agents/tasks/ep08-frontend-finish/plan.md
- **Note:** Built: 15 seconds (`REQUEST_TIMEOUT_MS`), the story's test value.

## EP09

### EP-09 File storage

#### OQ-EP09-01

- **Question:** How long are piece photos, reference images and PO attachments kept?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-09-file-storage.md §17; docs/stories/EP-09-stories.md "Open questions affecting these stories" (EP-09-S12)
  - docs/stories/EP-09-stories.md, inline note in EP-09-S12
  - docs/stories/EP-29-stories.md, inline note in EP-29-S1, EP-29-S4
  - docs/setup/files.md "Open items"
  - .agents/tasks/jewelops---jewellery-enterprise-suite-ep09-files-2026-11-22/pr-body.md
- **Note:** Working values: PO files 365 days; other classes kept. "Not decided".

#### OQ-EP09-02

- **Question:** What is the maximum file size, and which types are allowed (images only, or PDF and other PO formats)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-09-file-storage.md §17; docs/stories/EP-09-stories.md "Open questions affecting these stories" (EP-09-S3, S4, S11)
  - docs/stories/EP-09-stories.md, inline note in EP-09-S3
  - docs/setup/files.md
- **Note:** Working values: 10 MB; JPEG, PNG, WebP; PDF only as a PO attachment.

#### OQ-EP09-03

- **Question:** What are the thumbnail and display pixel sizes, and how long does a signed file link last?
- **Status:** Unanswered
- **Sources:**
  - docs/stories/EP-09-stories.md, inline note in EP-09-S4, EP-09-S5
  - docs/setup/files.md "Open items"
- **Note:** Working values: 320 px and 1600 px; 15 minutes. Not stated in the sources.

## EP10

### EP-10 Background jobs

#### OQ-EP10-01

- **Question:** Who may see job run history and retry a failed job: the owner, or only operations?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-10-background-jobs.md §17; docs/stories/EP-10-stories.md "Open questions affecting these stories" (EP-10-S13)
  - docs/stories/EP-10-stories.md, inline note in EP-10-S13
  - .agents/tasks/ep10-jobs/pr-body.md "Other open items"
- **Note:** Built: owner only. Stories say it is decided through the permission matrix, but the epic §17 and the EP-10 PR still list it, so it is marked Unanswered.

#### OQ-EP10-02

- **Question:** How often, and through which channel, is a karigar reminded while a job stays overdue?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-10-background-jobs.md §17; docs/stories/EP-10-stories.md "Open questions affecting these stories" (EP-10-S7)
  - docs/epics/EP-19-order-copy-and-karigar-jobs.md §17; docs/stories/EP-19-stories.md "Open questions affecting these stories" (EP-19-S9)
  - docs/stories/EP-10-stories.md, inline note in EP-10-S7
  - docs/stories/EP-19-stories.md, inline note in EP-19-S9
  - .agents/tasks/jewelops-ep15-ep19/ep19/plan.md ("stop-gaps")
- **Note:** Built: once per job per day, delivered by EP-11. The user did not object; no answer recorded.

#### OQ-EP10-03

- **Question:** At what hour does the daily overdue-job check run?
- **Status:** Unanswered
- **Sources:**
  - .agents/tasks/ep10-jobs/pr-body.md "Other open items"
- **Note:** Built: 00:05 Asia/Kolkata; the sources name no hour.

## EP11

### EP-11 Notifications engine

#### OQ-EP11-01

- **Question:** Which events notify by WhatsApp, and which only in the app?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-11-notifications-engine.md §17; docs/stories/EP-11-stories.md "Open questions affecting these stories" (EP-11-S6, S9, S13)
  - docs/stories/EP-11-stories.md, inline note in EP-11-S9
  - docs/setup/notifications.md
- **Note:** Not answered; current reading: every owner notice except the "for information" group, when its kind has a template reference.

#### OQ-EP11-02

- **Question:** How long is the escalation wait from staff to owner?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-11-notifications-engine.md §17; docs/stories/EP-11-stories.md "Open questions affecting these stories" (EP-11-S7)
  - docs/stories/EP-11-stories.md, inline note in EP-11-S7
  - docs/setup/notifications.md
- **Answer:** 4 hours (`settings.lead_escalation_minutes`, default 240).
- **Decided by / when:** User, EP-11 planning (2026-11)
- **Decided in:** `.agents/tasks/ep11-notifications/plan.md`; `docs/setup/notifications.md`

#### OQ-EP11-03

- **Question:** Are there quiet hours when WhatsApp notifications are held?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-11-notifications-engine.md §17; docs/stories/EP-11-stories.md "Open questions affecting these stories" (EP-11-S7, S13)
  - docs/stories/EP-11-stories.md, inline note in EP-11-S13
  - docs/setup/notifications.md
- **Answer:** Yes: 21:00 to 09:00 Asia/Kolkata. A WhatsApp notice made then is sent at 09:00. App, email and escalation timing are not held.
- **Decided by / when:** User, EP-11 planning (2026-11)
- **Decided in:** `.agents/tasks/ep11-notifications/plan.md`; `docs/setup/notifications.md`

#### OQ-EP11-04

- **Question:** Do staff and karigars get their own channel preferences, or only the owner?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-11-notifications-engine.md §17; docs/stories/EP-11-stories.md "Open questions affecting these stories" (EP-11-S6, S8, S9)
  - docs/stories/EP-11-stories.md, inline note in EP-11-S6, EP-11-S8, EP-11-S9
  - docs/setup/settings.md
- **Answer:** The owner sets them for each role (`staffNotifyChannels`, `karigarNotifyChannels`, app only by default). All three off is refused.
- **Decided by / when:** User, EP-11 planning; all-off rule 2026-12-02
- **Decided in:** `.agents/tasks/ep11-notifications/plan.md`; `docs/setup/settings.md`

#### OQ-EP11-05

- **Question:** Should a failed account email (activation or reset) alert the owner or re-issue the link automatically?
- **Status:** Unanswered
- **Sources:**
  - docs/followups.md FU-048
- **Note:** Today the remedy is a new link by hand.

## EP12

### EP-12 Whatsapp integration

#### OQ-EP12-01

- **Question:** Does the WhatsApp provider also store message data in India?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-12-whatsapp-integration.md §17; docs/stories/EP-12-stories.md "Open questions affecting these stories" (EP-12-S1)
  - docs/stories/EP-12-stories.md, inline note in EP-12-S1
  - .agents/tasks/ep12-whatsapp/plan.md "Open questions"
- **Note:** No code depends on it; listed for the owner.

#### OQ-EP12-02

- **Question:** Which opt-out keywords are recognised, in which languages?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-12-whatsapp-integration.md §17; docs/stories/EP-12-stories.md "Open questions affecting these stories" (EP-12-S10)
  - docs/epics/EP-39-security-and-data-protection.md §17; docs/stories/EP-39-stories.md "Open questions affecting these stories" (EP-39-S5)
  - docs/stories/EP-12-stories.md, inline note in EP-12-S10
  - docs/stories/EP-39-stories.md, inline note in EP-39-S5
  - .agents/tasks/ep39-security/plan.md
  - .agents/tasks/ep12-whatsapp/plan.md
- **Note:** Built: `STOP` only, whole message, case-insensitive. A plan default, not a decision.

#### OQ-EP12-03

- **Question:** How long are inbound and outbound WhatsApp message bodies kept?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-12-whatsapp-integration.md §17; docs/stories/EP-12-stories.md "Open questions affecting these stories" (EP-12-S4, S7)
  - docs/stories/EP-12-stories.md, inline note in EP-12-S4
  - .agents/tasks/ep12-whatsapp/plan.md
- **Note:** Bodies kept; no purge job.

#### OQ-EP12-04

- **Question:** May operations staff, not only the Owner, register templates?
- **Status:** Unanswered
- **Sources:**
  - docs/stories/EP-12-stories.md, inline note in EP-12-S2
  - .agents/tasks/ep12-whatsapp/plan.md
- **Note:** Built: owner only "until decided".

## EP13

### EP-13 Shop settings

#### OQ-EP13-01

- **Question:** May the owner switch all notification channels off at once, or must one stay on?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-13-shop-settings.md §17; docs/stories/EP-13-stories.md "Open questions affecting these stories" (EP-13-S6)
  - docs/stories/EP-13-stories.md, inline note in EP-13-S6
  - docs/setup/settings.md
- **Answer:** One must stay on. All three off is refused with "Keep at least one way to reach you switched on." The same holds for the staff and karigar channel settings.
- **Decided by / when:** Owner, 2026-11-28 (staff and karigar rule 2026-12-02)
- **Decided in:** `docs/setup/settings.md`

#### OQ-EP13-02

- **Question:** What time of day do wishes go out, and can the owner change it? Is 9 am fixed or a setting?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-13-shop-settings.md §17; docs/stories/EP-13-stories.md "Open questions affecting these stories" (EP-10 says 9 am)
  - docs/epics/EP-33-wishes.md §17; docs/stories/EP-33-stories.md "Open questions affecting these stories" (EP-33-S1, S3, S9)
  - docs/stories/EP-13-stories.md, inline note in EP-13-S7
  - docs/stories/EP-33-stories.md, inline note in EP-33-S9
  - docs/setup/settings.md
  - docs/followups.md FU-059
- **Answer:** Fixed at 9 am. There is no `wishSendTime` key.
- **Decided by / when:** Owner, 2026-11-28
- **Decided in:** `docs/setup/settings.md`
- **Note:** EP-33-S9 still says it uses `wishSendTime`; that key was dropped.

#### OQ-EP13-03

- **Question:** When the lead timer changes, do scheduled SLA jobs of leads already waiting move?
- **Status:** Unanswered
- **Sources:**
  - docs/followups.md FU-056
- **Note:** Today they keep their original due time. Owned by EP-28.

#### OQ-EP13-04

- **Question:** Should `readSettings` return the location id (uuids stay on the server), or should the story text change?
- **Status:** Unanswered
- **Sources:**
  - docs/followups.md FU-060
- **Note:** EP-13-S1 AC6 asks for the id.

## EP14

### EP-14 Scale registry

#### OQ-EP14-01

- **Question:** What are the exact readabilities and capacities of the real scales in the shop?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-14-scale-registry.md §17; docs/stories/EP-14-stories.md "Open questions affecting these stories" (EP-14-S2)
  - docs/epics/EP-41-launch-and-data-migration.md §17; docs/stories/EP-41-stories.md "Open questions affecting these stories" (EP-41-S5)
  - docs/stories/EP-14-stories.md, inline note in EP-14-S2
  - docs/stories/EP-41-stories.md, inline note in EP-41-S5
  - docs/ux/SCOPE-ANALYSIS.md Appendix E
- **Note:** The registry seed is for development only.

#### OQ-EP14-02

- **Question:** When the owner edits the readability of a scale already used by open parcels, do those parcels keep the old figure or take the new one?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-14-scale-registry.md §17; docs/stories/EP-14-stories.md "Open questions affecting these stories" (EP-14-S5, S6, S7)
  - docs/stories/EP-14-stories.md, inline note in EP-14-S6
  - docs/followups.md FU-053
- **Note:** Built reading: block edits while the scale is in use. EP-14-S3 to S8, S12 not started.

#### OQ-EP14-03

- **Question:** Should the registry hold calibration dates and block a scale past its calibration date?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-14-scale-registry.md §17; docs/stories/EP-14-stories.md "Open questions affecting these stories" (EP-14-S1, S7)

#### OQ-EP14-04

- **Question:** Is a scale tied to one counter, or can any staff use any scale?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-14-scale-registry.md §17; docs/stories/EP-14-stories.md "Open questions affecting these stories" (EP-14-S8, S9)
  - docs/stories/EP-14-stories.md, inline note in EP-14-S8
  - docs/followups.md FU-054
- **Note:** No counter assignments exist yet.

#### OQ-EP14-05

- **Question:** Is a weighing above a scale's capacity warned and saved, or refused?
- **Status:** Unanswered
- **Sources:**
  - docs/followups.md FU-054(1)
  - .agents/tasks/ep14-scale-registry/plan.md
- **Note:** Built: a warning only. The story says EP-21 decides.

## EP15

### EP-15 Reference data

#### OQ-EP15-01

- **Question:** Which tag number format is used, and does the counter reset each year?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-15-reference-data.md §17; docs/stories/EP-15-stories.md "Open questions affecting these stories" (EP-15-S6, S7)
  - docs/stories/EP-15-stories.md, inline note in EP-15-S6, EP-15-S7
  - .agents/tasks/jewelops-ep15-ep19/ep15/plan.md "User decisions"
- **Answer:** `TAG-MMYY-NNNN` (month and year from the shop date in Asia/Kolkata). One counter keeps going across months (TAG-1126-9405, then TAG-1226-9406), zero-padded to 4 digits and growing past 9999. The 45 existing `TAG-NNNN` tags are kept.
- **Decided by / when:** User, EP-15 planning
- **Decided in:** `.agents/tasks/jewelops-ep15-ep19/ep15/plan.md`; `docs/setup/reference-data.md`
- **Note:** The user chose a third format; the epic and stories still list the two options.

#### OQ-EP15-02

- **Question:** Must a HUID be unique across all pieces, and is it required on every piece?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-15-reference-data.md §17; docs/stories/EP-15-stories.md "Open questions affecting these stories" (EP-15-S8)
  - docs/stories/EP-15-stories.md, inline note in EP-15-S8
  - .agents/tasks/jewelops-ep15-ep19/ep15/plan.md
- **Answer:** Unique across all pieces of the shop, and a piece may have no HUID (partial unique index `pieces_shop_huid`).
- **Decided by / when:** User, EP-15 planning (Q3)
- **Decided in:** `.agents/tasks/jewelops-ep15-ep19/ep15/plan.md`

#### OQ-EP15-03

- **Question:** What is the full HUID format rule (length, characters)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-15-reference-data.md §17; docs/stories/EP-15-stories.md "Open questions affecting these stories" (EP-15-S8)
  - docs/followups.md FU-065, FU-068
- **Note:** Built: 6 characters, A to Z and 0 to 9, "proposed in the story".

#### OQ-EP15-04

- **Question:** How are stone carats converted to grams, and to how many decimals?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-15-reference-data.md §17; docs/stories/EP-15-stories.md "Open questions affecting these stories" (EP-15-S9)
  - docs/epics/EP-21-parcel-intake-and-tagging.md §17; docs/stories/EP-21-stories.md "Open questions affecting these stories" (EP-21-S6)
  - docs/stories/EP-15-stories.md, inline note in EP-15-S9
  - docs/stories/EP-21-stories.md, inline note in EP-21-S6
  - docs/followups.md FU-062
  - .agents/tasks/ep21-parcel-tagging/plan.md (FU-EP21-05)
- **Note:** No conversion is built; stones are entered in grams.

#### OQ-EP15-05

- **Question:** What is a design, who creates it, and how are "Asked for N times" and "Sold out" counted?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-15-reference-data.md §17; docs/stories/EP-15-stories.md "Open questions affecting these stories" (EP-15-S10, S11)
  - docs/epics/EP-22-stock-and-piece-lifecycle.md §17; docs/stories/EP-22-stories.md "Open questions affecting these stories" (EP-22-S9)
  - docs/stories/EP-15-stories.md, inline note in EP-15-S10, EP-15-S11
  - docs/stories/EP-22-stories.md, inline note in EP-22-S9
  - docs/epics/README.md "Gaps found" table (G3)
  - .agents/tasks/jewelops-ep15-ep19/ep15/plan.md
- **Answer:** An explicit design record created by hand by owner or staff; pieces are linked to it. "Asked for N times" counts lead items that point at the design. "Sold out": at least one piece has been in stock and none is now.
- **Decided by / when:** User, EP-15 planning (Q1)
- **Decided in:** `.agents/tasks/jewelops-ep15-ep19/ep15/plan.md`

#### OQ-EP15-06

- **Question:** Are specialties the same list as styles?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-15-reference-data.md §17; docs/stories/EP-15-stories.md "Open questions affecting these stories" (EP-15-S1, S2)
  - docs/stories/EP-15-stories.md, inline note in EP-15-S1, EP-15-S2
  - docs/setup/reference-data.md
  - .agents/tasks/jewelops-ep15-ep19/ep15/plan.md
- **Answer:** Separate lists: `specialties` (SPC- codes) beside `styles` (STY-).
- **Decided by / when:** Implementation (EP-15 build)
- **Decided in:** `.agents/tasks/jewelops-ep15-ep19/ep15/plan.md`
- **Note:** No owner answer; the story allowed either reading.

#### OQ-EP15-07

- **Question:** Which inclusion types exist, and which are weighed in carats?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-15-reference-data.md §17; docs/stories/EP-15-stories.md "Open questions affecting these stories" (EP-15-S2, S9)
  - docs/stories/EP-15-stories.md, inline note in EP-15-S2
  - docs/followups.md FU-062
- **Note:** Seed marks stones `ct` and kemp, lac, pearls `g`, for dev only. EP-15-S9 not started.

#### OQ-EP15-08

- **Question:** Should Reserve Next tag number return the same number on a retry (Idempotency-Key)?
- **Status:** Unanswered
- **Sources:**
  - docs/followups.md FU-064
- **Note:** Today a retry burns a number.

## EP16

### EP-16 Karigar master

#### OQ-EP16-01

- **Question:** Does a changed wastage allowance apply only to jobs issued after the change, or also to jobs already open?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-16-karigar-master.md §17; docs/stories/EP-16-stories.md "Open questions affecting these stories" (EP-16-S5)
- **Answer:** New jobs only. Jobs already sent keep the allowance they were sent with (`order_copies.allowance_bp` is copied at send).
- **Decided by / when:** User, decision 1a (EP-19 planning)
- **Decided in:** `.agents/tasks/jewelops-ep15-ep19/ep19/plan.md`; `docs/setup/order-copy.md`

#### OQ-EP16-02

- **Question:** Can a karigar with open jobs be deactivated if the owner takes the gold back first?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-16-karigar-master.md §17; docs/stories/EP-16-stories.md "Open questions affecting these stories" (EP-16-S7)
  - docs/followups.md FU-029
  - docs/STORY-STATUS.md EP-16-S7
- **Note:** Only open jobs block deactivation today; the gold-with-karigar check needs the EP-18 ledger.

#### OQ-EP16-03

- **Question:** Should the workshop location be free text or an address with a map pin?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-16-karigar-master.md §17; docs/stories/EP-16-stories.md "Open questions affecting these stories" (EP-16-S1, S4)
- **Note:** Built reading: free text (story EP-16-S1 stores free text).

## EP17

### EP-17 Customer master

#### OQ-EP17-01

- **Question:** Who may add a customer: staff (mockup 11 "Add a customer and send wishes") or owner only (the mockups README places onboarding under owner-level)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-17-customer-master.md §17; docs/stories/EP-17-stories.md "Open questions affecting these stories" (EP-17-S3, S6)
  - docs/followups.md FU-040(5)
- **Note:** Built: staff and owner may add a customer (listed as an owner decision).

#### OQ-EP17-02

- **Question:** Can two customers share a phone (family members)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-17-customer-master.md §17; docs/stories/EP-17-stories.md "Open questions affecting these stories" (EP-17-S4, S10)
  - docs/followups.md FU-040(1)
  - .agents/tasks/ep17-customer-master/plan.md (decision 1)
- **Note:** Built: one phone per customer (unique key `customers_shop_id_phone_key`), so family members cannot share one. Listed in FU-040 as an owner decision still to confirm.

#### OQ-EP17-03

- **Question:** How long is a deleted customer's anonymised history kept?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-17-customer-master.md §17; docs/stories/EP-17-stories.md "Open questions affecting these stories" (EP-17-S13)
  - docs/followups.md FU-038
- **Note:** No retention rule for anonymised history or consent events.

#### OQ-EP17-04

- **Question:** Are `city` and `notes` erased too when a customer is erased?
- **Status:** Unanswered
- **Sources:**
  - docs/stories/EP-17-stories.md, inline note in EP-17-S13
  - docs/setup/customers.md
  - docs/followups.md FU-038
  - .agents/tasks/ep17-customer-master/plan.md (decision 8)
- **Note:** Built: only the five fields of FR-17-13 are cleared; city and notes stay, "no rule added". A legal review of the wording is also listed.

## EP18

### EP-18 Metal pool ledger

#### OQ-EP18-01

- **Question:** Is the pool one number or one per purity (22K and 18K)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-18-metal-pool-ledger.md §17; docs/stories/EP-18-stories.md "Open questions affecting these stories" (EP-18-S1, S3)
  - docs/followups.md FU-045(2)
- **Note:** Built: one number per shop, purity ignored.

#### OQ-EP18-02

- **Question:** Who may post an opening or adjustment entry besides the owner?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-18-metal-pool-ledger.md §17; docs/stories/EP-18-stories.md "Open questions affecting these stories" (EP-18-S2, S8)
  - docs/followups.md FU-045(3)
- **Note:** Built: owner only.

#### OQ-EP18-03

- **Question:** Does unused gold returned by a karigar go back to the pool, and is it weighed in?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-18-metal-pool-ledger.md §17; docs/stories/EP-18-stories.md "Open questions affecting these stories" (EP-18-S7)
  - docs/followups.md FU-045(4)
- **Note:** Built: the owner records the return, capped by the job's issued gold less earlier returns; no scale id.

## EP19

### EP-19 Order copy and karigar jobs

#### OQ-EP19-01

- **Question:** G3: what does "Order another from Vijay" copy from the sold piece?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-19-order-copy-and-karigar-jobs.md §17; docs/stories/EP-19-stories.md "Open questions affecting these stories" (EP-19-S13)
  - .agents/tasks/jewelops-ep15-ep19/ep19/plan.md
  - docs/followups.md FU-070
- **Note:** Stop-gap built: a reorder copies design, category, style and karigar only; the user did not object.

#### OQ-EP19-02

- **Question:** Can an order copy be edited after send, and can a job be cancelled after accepted?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-19-order-copy-and-karigar-jobs.md §17; docs/stories/EP-19-stories.md "Open questions affecting these stories" (EP-19-S11)
- **Answer:** Cancelling after accept is not allowed: only a job in `sent` can be cancelled (its issued gold returns to the pool). Editing an order copy after send is not built.
- **Decided by / when:** User, decision 2a (EP-19 planning)
- **Decided in:** `.agents/tasks/jewelops-ep15-ep19/ep19/plan.md`; `docs/setup/order-copy.md`
- **Note:** The edit-after-send half has no decision, only "no story, not built".

## EP20

### EP-20 Karigar portal pwa

#### OQ-EP20-01

- **Question:** Should the karigar app be installable to the home screen? It needs only a web app manifest and icons, no offline support.
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-20-karigar-portal-pwa.md §17; docs/stories/EP-20-stories.md "Open questions affecting these stories" (EP-20-S12a)
  - docs/decisions/D5-D6-karigar-app.md "Still open"
- **Answer:** No home-screen install in v1; not built (EP-20-S12a stays Deferred).
- **Decided by / when:** User, "rest as recommended" (answer 6, EP-20 planning)
- **Decided in:** .agents/tasks/ep20-karigar-portal/plan.md "User answers"
- **Note:** docs/decisions/D5-D6-karigar-app.md, PRODUCTION-SCOPE and the EP-20 epic still list the question as open.

#### OQ-EP20-02

- **Question:** Should the karigar see the due date the desk asked for after confirming their own?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-20-karigar-portal-pwa.md §17; docs/stories/EP-20-stories.md "Open questions affecting these stories" (EP-20-S3, S4)
- **Answer:** The desk's date shows only in the accept box of a `sent` job; any confirmed date from today on is accepted.
- **Decided by / when:** User, "rest as recommended" (answers 4 and 5, EP-20 planning)
- **Decided in:** .agents/tasks/ep20-karigar-portal/plan.md "User answers"

## EP21

### EP-21 Parcel intake and tagging

#### OQ-EP21-01

- **Question:** What does presence show when two staff open the same item?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-21-parcel-intake-and-tagging.md §17; docs/stories/EP-21-stories.md "Open questions affecting these stories" (EP-21-S12)
- **Answer:** Presence shows the name only and never blocks: a save is never refused because of presence.
- **Decided by / when:** User, "recommendation" (EP-21 planning)
- **Decided in:** `.agents/tasks/ep21-parcel-tagging/plan.md`

#### OQ-EP21-02

- **Question:** How long may a draft piece wait before it is flagged?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-21-parcel-intake-and-tagging.md §17; docs/stories/EP-21-stories.md "Open questions affecting these stories" (EP-21-S10)
- **Answer:** A draft piece is flagged after 3 days (`DRAFT_FLAG_DAYS = 3`).
- **Decided by / when:** User, "recommendation" (EP-21 planning)
- **Decided in:** `.agents/tasks/ep21-parcel-tagging/plan.md`
- **Note:** The plan records FU-EP21-02: confirm the number or make it an owner setting. Treated as answered because the user replied "recommendation".

#### OQ-EP21-03
- **Question:** What does "manage the stack value and match it" mean in the final summing up of a parcel with tags: is it the tag weight added into the sum, the stone value, or something else (the user said it is not the stock value)?
- **Status:** Unanswered
- **Sources:**
  - docs/stories/EP-21-stories.md, EP-21-S15; docs/stories/EP-23-stories.md, EP-23-S15
  - .agents/tasks/parcel-tag-weight/plan.md "Stack value"
- **Note:** Built as the tag weight added into the final sum: pieces plus tag weight against the parcel weight, in gross and pure gold, with the stone line unchanged (FU-EP21-12). If "stack" meant "stone value", nothing more is needed: stones are already matched by the same gate. The user also left question 5 of the planning round unclear; the interim answer is that the person who weighs the parcel enters the tag weight.
## EP22

### EP-22 Stock and piece lifecycle

#### OQ-EP22-01

- **Question:** Which pieces count in "With QC": draft only, or with_owner too?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-22-stock-and-piece-lifecycle.md §17; docs/stories/EP-22-stories.md "Open questions affecting these stories" (EP-22-S3, S8)
  - docs/stories/EP-22-stories.md, inline note in EP-22-S3, EP-22-S8
  - docs/stories/EP-27-stories.md, inline note in EP-27-S4
- **Note:** One server function counts it, so the answer changes one place.

## EP23

### EP-23 Exact match gate and owner clearance

#### OQ-EP23-01

- **Question:** Should a sent-back parcel keep its first tags for comparison?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-23-exact-match-gate-and-owner-clearance.md §17; docs/stories/EP-23-stories.md "Open questions affecting these stories" (EP-23-S9)
  - docs/stories/EP-23-stories.md, inline note in EP-23-S9

#### OQ-EP23-02

- **Question:** Should an exact release by staff also be audited?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-23-exact-match-gate-and-owner-clearance.md §17; docs/stories/EP-23-stories.md "Open questions affecting these stories" (EP-23-S4)
  - docs/stories/EP-23-stories.md, inline note in EP-23-S4
- **Answer:** Yes: an exact release by staff is also audited (a `parcel_released` entry).
- **Decided by / when:** Recorded as answered in the EP-23-S4 story text (who answered is not recorded)
- **Decided in:** docs/stories/EP-23-stories.md EP-23-S4
- **Note:** The prototype writes none; the epic §17 still lists it. Source of the answer is unclear.

## EP24

### EP-24 Stop the line

#### OQ-EP24-01

- **Question:** Can the person who raised a problem withdraw it before the owner clears it, or only the owner?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-24-stop-the-line.md §17; docs/stories/EP-24-stories.md "Open questions affecting these stories" (EP-24-S9)

#### OQ-EP24-02

- **Question:** Through which channel is the owner told of a raised problem, and is staff told first (A3, D8, EP-11 settings)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-24-stop-the-line.md §17; docs/stories/EP-24-stories.md "Open questions affecting these stories" (EP-24-S11)

#### OQ-EP24-03

- **Question:** Should a problem carry a category (stones, hallmark, missing piece, other) for reports?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-24-stop-the-line.md §17; docs/stories/EP-24-stories.md "Open questions affecting these stories" (EP-24-S1, EP-24-S3, EP-24-S4, EP-24-S5)

#### OQ-EP24-04

- **Question:** Can a problem carry a photo, and where is it stored (EP-09)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-24-stop-the-line.md §17; docs/stories/EP-24-stories.md "Open questions affecting these stories" (EP-09)

#### OQ-EP24-05

- **Question:** Must the owner give a reason when clearing?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-24-stop-the-line.md §17; docs/stories/EP-24-stories.md "Open questions affecting these stories" (EP-24-S9, EP-24-S13)
  - docs/stories/EP-24-stories.md, inline note in EP-24-S9, EP-24-S13
- **Answer:** Yes: the owner gives a reason when clearing.
- **Decided by / when:** Recorded as answered in the EP-24-S9 and S13 story text (who answered is not recorded)
- **Decided in:** docs/stories/EP-24-stories.md EP-24-S9, EP-24-S13
- **Note:** The epic §17 still lists it. Source of the answer is unclear.

## EP25

### EP-25 Edit proposals

#### OQ-EP25-01

- **Question:** Is the edit-proposal flow (staff propose, owner applies with a WhatsApp code) confirmed?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-25-edit-proposals.md §17; docs/stories/EP-25-stories.md "Open questions affecting these stories"
- **Answer:** The owner edit-code flow is confirmed: staff propose, the owner applies, the code goes by WhatsApp to the owner; D4 does not change it.
- **Decided by / when:** Owner
- **Decided in:** docs/decisions/D4-sign-in.md "What stays on WhatsApp"

#### OQ-EP25-02

- **Question:** May a piece have more than one open proposal at once, on the same or different fields?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-25-edit-proposals.md §17; docs/stories/EP-25-stories.md "Open questions affecting these stories" (EP-25-S1, EP-25-S2)
- **Note:** The index and flows allow either answer.

#### OQ-EP25-03

- **Question:** May the proposer withdraw a proposal before the owner decides?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-25-edit-proposals.md §17; docs/stories/EP-25-stories.md "Open questions affecting these stories" (EP-25-S1, EP-25-S10)
- **Note:** The index and flows allow either answer.

#### OQ-EP25-04

- **Question:** Must the owner give a reason when refusing?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-25-edit-proposals.md §17; docs/stories/EP-25-stories.md "Open questions affecting these stories" (EP-25-S10, EP-25-S14)
- **Note:** The index and flows allow either answer.

## EP26

### EP-26 Stock out

#### OQ-EP26-01

- **Question:** Must reference numbers and invoice numbers be unique, and in what format?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-26-stock-out.md §17; docs/stories/EP-26-stories.md "Open questions affecting these stories" (EP-26-S1, S7)

#### OQ-EP26-02

- **Question:** Is a mistaken stock-out ever reversible, and by whom? Mockup 06 says no edit at all.
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-26-stock-out.md §17; docs/stories/EP-26-stories.md "Open questions affecting these stories" (EP-26-S7, S10)

## EP27

### EP-27 Scrap

#### OQ-EP27-01

- **Question:** What purity does recovered gold carry in the pool (for example 22K and 18K pieces melted together)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-27-scrap.md §17; docs/stories/EP-27-stories.md "Open questions affecting these stories" (EP-27-S6)
- **Note:** Built readings: pool entry credits the tag net; no withdrawn status; no reason asked when declining.

#### OQ-EP27-02

- **Question:** Is the credited figure the tag net, or a re-weighed figure after melting, and who records any melting loss?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-27-scrap.md §17; docs/stories/EP-27-stories.md "Open questions affecting these stories" (EP-27-S6)
- **Note:** Built readings: pool entry credits the tag net; no withdrawn status; no reason asked when declining.

#### OQ-EP27-03

- **Question:** Can a staff member withdraw a pending request?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-27-scrap.md §17; docs/stories/EP-27-stories.md "Open questions affecting these stories" (EP-27-S1, S2)
- **Note:** Built readings: pool entry credits the tag net; no withdrawn status; no reason asked when declining.

#### OQ-EP27-04

- **Question:** Must the owner give a reason when declining?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-27-scrap.md §17; docs/stories/EP-27-stories.md "Open questions affecting these stories" (EP-27-S7)
- **Note:** Built readings: pool entry credits the tag net; no withdrawn status; no reason asked when declining.

## EP28

### EP-28 Leads manual intake and inbox

#### OQ-EP28-01

- **Question:** Can a lead be assigned to, or claimed by, one staff member, and can another take it over (`takenBy`)?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-28-leads-manual-intake-and-inbox.md §17; docs/stories/EP-28-stories.md "Open questions affecting these stories" (EP-28-S10)
- **Answer:** First taker keeps the lead; no takeover or reassignment.
- **Decided by / when:** User, recommendations accepted 2026-12 (EP-28 plan)
- **Decided in:** `.agents/tasks/jewelops---jewellery-enterprise-suite-ep28-leads/plan.md`

#### OQ-EP28-02

- **Question:** Does the clock stop at "being worked", or only when the customer gets a reply?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-28-leads-manual-intake-and-inbox.md §17; docs/stories/EP-28-stories.md "Open questions affecting these stories" (EP-28-S8)
- **Answer:** The clock stops when the lead is `being_worked`.
- **Decided by / when:** User, recommendations accepted 2026-12 (EP-28 plan)
- **Decided in:** `.agents/tasks/jewelops---jewellery-enterprise-suite-ep28-leads/plan.md`

## EP29

### EP-29 Leads automatic po intake

#### OQ-EP29-01

- **Question:** Where is the parser hosted, and does personal data leave India? D10 (India region) is decided for the system's own hosting; the parser provider must be checked against it.
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-29-leads-automatic-po-intake.md §17; docs/stories/EP-29-stories.md "Open questions affecting these stories" (EP-29-S5)
- **Note:** EP-29 is not built.

#### OQ-EP29-02

- **Question:** Which parser provider and model, and is the existing `@google/genai` dependency the choice?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-29-leads-automatic-po-intake.md §17; docs/stories/EP-29-stories.md "Open questions affecting these stories" (EP-29-S5)
- **Note:** EP-29 is not built.

#### OQ-EP29-03

- **Question:** What confidence thresholds make a field "check this" and a lead unreadable?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-29-leads-automatic-po-intake.md §17; docs/stories/EP-29-stories.md "Open questions affecting these stories" (EP-29-S5, S6)
- **Note:** EP-29 is not built.

#### OQ-EP29-04

- **Question:** How long are attachments and raw messages kept?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-29-leads-automatic-po-intake.md §17; docs/stories/EP-29-stories.md "Open questions affecting these stories" (EP-29-S1, S4, S10)
- **Note:** EP-29 is not built.

#### OQ-EP29-05

- **Question:** How are several messages in one thread treated: one lead or several?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-29-leads-automatic-po-intake.md §17; docs/stories/EP-29-stories.md "Open questions affecting these stories" (EP-29-S3, S12)
- **Note:** EP-29 is not built.

#### OQ-EP29-06

- **Question:** Which email address or mailbox is the shop inbox?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-29-leads-automatic-po-intake.md §17; docs/stories/EP-29-stories.md "Open questions affecting these stories" (EP-29-S2)
- **Note:** EP-29 is not built.

## EP30

### EP-30 Lead conversion

#### OQ-EP30-01

- **Question:** Is the customer told when a made piece is ready (mockup 18 "so the customer can be told"), by whom and through which channel (D8)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-30-lead-conversion.md §17; docs/stories/EP-30-stories.md "Open questions affecting these stories" (EP-30-S5)
- **Note:** Nothing is sent to the customer; one piece per line until decided.

#### OQ-EP30-02

- **Question:** Can one line link several pieces (for example a pair of bangles tagged separately)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-30-lead-conversion.md §17; docs/stories/EP-30-stories.md "Open questions affecting these stories" (EP-30-S1, S4)
- **Note:** Nothing is sent to the customer; one piece per line until decided.

#### OQ-EP30-03

- **Question:** Does a line whose linked piece was sold stay routed (counting toward converted), or return to unrouted?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-30-lead-conversion.md §17; docs/stories/EP-30-stories.md "Open questions affecting these stories" (EP-30-S2, S8)
  - docs/stories/EP-30-stories.md, inline note in EP-30-S2, EP-30-S8
- **Answer:** A line whose piece is gone keeps its route and still counts toward converted.
- **Decided by / when:** Recorded as decided in EP-30-S4/S8 story text (who answered is not recorded)
- **Decided in:** docs/stories/EP-30-stories.md EP-30-S4, EP-30-S8
- **Note:** The epic §17 still lists it.

#### OQ-EP30-04

- **Question:** Can a line with quantity 2 be split, one from stock and one made?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-30-lead-conversion.md §17; docs/stories/EP-30-stories.md "Open questions affecting these stories" (EP-30-S4)
  - docs/stories/EP-30-stories.md, inline note in EP-30-S4
- **Answer:** A line with quantity 2 cannot be split: a link covers one piece, otherwise make it.
- **Decided by / when:** Recorded as decided in EP-30-S4 story text (who answered is not recorded)
- **Decided in:** docs/stories/EP-30-stories.md EP-30-S4
- **Note:** The story also lists the question in the same paragraph as open; marked Answered on the AC wording only.

## EP31

### EP-31 Staff today home

#### OQ-EP31-01

- **Question:** What is the card ranking rule: leads first (SCOPE-ANALYSIS §3) or stops first (prototype)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-31-staff-today-home.md §17; docs/stories/EP-31-stories.md "Open questions affecting these stories" (EP-31-S2)
  - docs/stories/EP-31-stories.md, inline note in EP-31-S2
- **Note:** Story EP-31-S2 says the rule "is answered" but gives no answer; EP-31 criteria are written for either.

#### OQ-EP31-02

- **Question:** A3: how long before the SLA does staff see a lead card (prototype: 2 hours)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-31-staff-today-home.md §17; docs/stories/EP-31-stories.md "Open questions affecting these stories" (EP-31-S6)

#### OQ-EP31-03

- **Question:** Should staff be able to dismiss or snooze a card?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-31-staff-today-home.md §17; docs/stories/EP-31-stories.md "Open questions affecting these stories" (EP-31-S1, S4, S5, S6)

## EP32

### EP-32 Owner decisions home

#### OQ-EP32-01

- **Question:** How is "Metal lost this month" defined (mockup 08 0.71%, 4.3 g across all jobs)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-32-owner-decisions-home.md §17; docs/stories/EP-32-stories.md "Open questions affecting these stories" (EP-32-S9)

## EP33

### EP-33 Wishes

#### OQ-EP33-01

- **Question:** Should a wish be sent on the day for a leap-day birthday (29 February) in other years?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-33-wishes.md §17; docs/stories/EP-33-stories.md "Open questions affecting these stories" (EP-33-S2)
- **Note:** Built reading where one exists: 29 February appears only when it exists; one template per occasion.

#### OQ-EP33-02

- **Question:** Is there one template per occasion, or several to choose from?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-33-wishes.md §17; docs/stories/EP-33-stories.md "Open questions affecting these stories" (EP-33-S8)
- **Note:** Built reading where one exists: 29 February appears only when it exists; one template per occasion.

#### OQ-EP33-03

- **Question:** Should wishes sent show on the customer's history (EP-17)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-33-wishes.md §17; docs/stories/EP-33-stories.md "Open questions affecting these stories" (EP-17)
- **Note:** Built reading where one exists: 29 February appears only when it exists; one template per occasion.

## EP34

### EP-34 Broadcast and catalogue share

#### OQ-EP34-01

- **Question:** Who may send a broadcast: any staff member, or only the owner?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-34-broadcast-and-catalogue-share.md §17; docs/stories/EP-34-stories.md "Open questions affecting these stories" (EP-34-S7)
  - docs/stories/EP-34-stories.md, inline note in EP-34-S7

#### OQ-EP34-02

- **Question:** Is there a limit on how often one customer can receive broadcasts?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-34-broadcast-and-catalogue-share.md §17; docs/stories/EP-34-stories.md "Open questions affecting these stories" (EP-34-S2, S7)
  - docs/stories/EP-34-stories.md, inline note in EP-34-S7

## EP35

### EP-35 Reports

#### OQ-EP35-01

- **Question:** Which figures does each section show, beyond those listed in SCOPE-ANALYSIS App. F and mockup 08?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-35-reports.md §17; docs/stories/EP-35-stories.md "Open questions affecting these stories" (EP-35-S1, S6, S8, S9, S10, S11)
- **Note:** EP-35 is not built.

#### OQ-EP35-02

- **Question:** What periods are offered (day, week, month, custom), and what is the default?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-35-reports.md §17; docs/stories/EP-35-stories.md "Open questions affecting these stories" (EP-35-S1, S4, S5)
- **Note:** EP-35 is not built.

#### OQ-EP35-03

- **Question:** Is export needed, and in which format?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-35-reports.md §17; docs/stories/EP-35-stories.md "Open questions affecting these stories" (EP-35-S1, S13)
- **Note:** EP-35 is not built.

#### OQ-EP35-04

- **Question:** Does any staff member see any report, or is every report owner-only?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-35-reports.md §17; docs/stories/EP-35-stories.md "Open questions affecting these stories" (EP-35-S1, S3)
- **Note:** EP-35 is not built.

#### OQ-EP35-05

- **Question:** Are report reads written to the audit log (EP-06)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-35-reports.md §17; docs/stories/EP-35-stories.md "Open questions affecting these stories" (EP-06)
- **Note:** EP-35 is not built.

## EP36

### EP-36 Scale and printer hardware

#### OQ-EP36-01

- **Question:** D9: which balances and printers does the shop use, and which interfaces do they support?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-36-scale-and-printer-hardware.md §17; docs/stories/EP-36-stories.md "Open questions affecting these stories" (EP-36-S1, S3, S4, S5, S6, S8, S10)
- **Note:** Hardware epic not built.

#### OQ-EP36-02

- **Question:** How does the browser reach a balance or printer: direct device access from the browser, or a small local program on the counter computer?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-36-scale-and-printer-hardware.md §17; docs/stories/EP-36-stories.md "Open questions affecting these stories" (EP-36-S3, S4, S5, S8, S10)
- **Note:** Hardware epic not built.

#### OQ-EP36-03

- **Question:** What does the tag label show (tag number, HUID, purity, weights), and which barcode format?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-36-scale-and-printer-hardware.md §17; docs/stories/EP-36-stories.md "Open questions affecting these stories" (EP-36-S8, S9, S12)
- **Note:** Hardware epic not built.

#### OQ-EP36-04

- **Question:** What does the parcel sheet show, and is it printed before tagging, after matching, or both (G8)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-36-scale-and-printer-hardware.md §17; docs/stories/EP-36-stories.md "Open questions affecting these stories" (EP-36-S10)
- **Note:** Hardware epic not built.

#### OQ-EP36-05

- **Question:** What happens to a device reading that has more decimals than the registered readability?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-36-scale-and-printer-hardware.md §17; docs/stories/EP-36-stories.md "Open questions affecting these stories" (EP-36-S4, S5)
- **Note:** Hardware epic not built.

#### OQ-EP36-06

- **Question:** Can staff scan to open a piece in stock search, or only at stock-out?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-36-scale-and-printer-hardware.md §17; docs/stories/EP-36-stories.md "Open questions affecting these stories" (EP-36-S11)
- **Note:** Hardware epic not built.

#### OQ-EP36-07

- **Question:** Does the karigar's own bench need any device support?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-36-scale-and-printer-hardware.md §17; docs/stories/EP-36-stories.md "Open questions affecting these stories" (EP-36-S1)
- **Note:** Hardware epic not built.

## EP37

### EP-37 Observability

#### OQ-EP37-01

- **Question:** D1a: which logs and metrics does the chosen cloud provider offer built in, and what still needs a separate tool?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-37-observability.md §17; docs/stories/EP-37-stories.md "Open questions affecting these stories" (EP-37-S1, S9)
- **Answer:** CloudWatch only (Logs, Metrics, Alarms, Dashboards), no extra vendor. Locally, JSON lines on stdout.
- **Decided by / when:** Owner, "accept all recommendations"
- **Decided in:** `.agents/tasks/jewelops---jewellery-enterprise-suite-ep37-observability/plan.md`

#### OQ-EP37-02

- **Question:** D10 is decided (India region): does the monitoring tool also need to store data in India?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-37-observability.md §17; docs/stories/EP-37-stories.md "Open questions affecting these stories" (EP-37-S3, S9, S11)
- **Answer:** Yes: CloudWatch in ap-south-1.
- **Decided by / when:** Owner, "accept all recommendations"
- **Decided in:** `.agents/tasks/jewelops---jewellery-enterprise-suite-ep37-observability/plan.md`

#### OQ-EP37-03

- **Question:** Who receives alerts (developer, owner, both), by which channel, and at which hours?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-37-observability.md §17; docs/stories/EP-37-stories.md "Open questions affecting these stories" (EP-37-S5, S6, S10)
- **Answer:** The developer gets every alert by email at any hour (`ALERT_EMAIL`). The owner also gets an in-app notice for a failed edit-token send and missed 9 am wishes.
- **Decided by / when:** Owner, "accept all recommendations"
- **Decided in:** `.agents/tasks/jewelops---jewellery-enterprise-suite-ep37-observability/plan.md`

#### OQ-EP37-04

- **Question:** How long are logs kept?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-37-observability.md §17; docs/stories/EP-37-stories.md "Open questions affecting these stories" (EP-37-S11)
- **Answer:** 30 days (`LOG_RETENTION_DAYS`).
- **Decided by / when:** Owner, "accept all recommendations"
- **Decided in:** `.agents/tasks/jewelops---jewellery-enterprise-suite-ep37-observability/plan.md`

#### OQ-EP37-05

- **Question:** How many failed uptime checks raise an alert?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-37-observability.md §17; docs/stories/EP-37-stories.md "Open questions affecting these stories" (EP-37-S4)
- **Answer:** 3 failed checks in a row, one check a minute (`UPTIME_FAILURES_BEFORE_ALERT`).
- **Decided by / when:** Owner, "accept all recommendations"
- **Decided in:** `.agents/tasks/jewelops---jewellery-enterprise-suite-ep37-observability/plan.md`

#### OQ-EP37-06

- **Question:** Should the owner see a short status line in the app when WhatsApp sending is down?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-37-observability.md §17; docs/stories/EP-37-stories.md "Open questions affecting these stories" (EP-37-S5)
- **Answer:** Not in v1; follow-up FU-EP37-06.
- **Decided by / when:** Owner, "accept all recommendations"
- **Decided in:** `.agents/tasks/jewelops---jewellery-enterprise-suite-ep37-observability/plan.md`

## EP38

### EP-38 Backup and recovery

#### OQ-EP38-01

- **Question:** D1a: which backup and point-in-time features does the chosen provider's managed PostgreSQL include, at what retention, and in which India region are backups stored (D10 is decided)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-38-backup-and-recovery.md §17; docs/stories/EP-38-stories.md "Open questions affecting these stories" (EP-38-S1, S2, S3, S4, S6, S10)
  - docs/followups.md FU-018
  - docs/setup/backup.md
- **Note:** Cloud half documented (AWS mapping in docs/setup/backup.md), not built.

#### OQ-EP38-02

- **Question:** What is the recovery time target (how long may the shop be down)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-38-backup-and-recovery.md §17; docs/stories/EP-38-stories.md "Open questions affecting these stories" (EP-38-S6, S8)
  - docs/followups.md FU-018
  - docs/setup/restore-drill.md
  - docs/setup/restore-drills.md
  - docs/setup/backup.md
  - .agents/tasks/ep38-backup/plan.md
- **Note:** Provisional 60-minute drill target (`--target-minutes`), awaiting the owner.

#### OQ-EP38-03

- **Question:** How long are backups kept?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-38-backup-and-recovery.md §17; docs/stories/EP-38-stories.md "Open questions affecting these stories" (EP-38-S2, S10)
  - docs/followups.md FU-018
  - docs/setup/backup.md
  - .env.example
  - .agents/tasks/ep38-backup/plan.md
- **Note:** Provisional 30 days (`BACKUP_RETENTION_DAYS`, `.env.example`).

#### OQ-EP38-04

- **Question:** How often is the restore drill run after launch?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-38-backup-and-recovery.md §17; docs/stories/EP-38-stories.md "Open questions affecting these stories" (EP-38-S8)
  - docs/followups.md FU-018
  - docs/setup/backup.md
  - docs/setup/restore-drill.md
- **Note:** The drill interval and the reminder are open.

#### OQ-EP38-05

- **Question:** G22: how is a DPDP deletion request handled in existing backups and after a restore?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-38-backup-and-recovery.md §17; docs/stories/EP-38-stories.md "Open questions affecting these stories" (EP-38-S6, S10)
- **Note:** Tied to G22.

#### OQ-EP38-06

- **Question:** Who approves a production restore: the owner, the operator, or both?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-38-backup-and-recovery.md §17; docs/stories/EP-38-stories.md "Open questions affecting these stories" (EP-38-S6)
  - docs/followups.md FU-018
  - docs/setup/backup.md
  - docs/setup/restore-drill.md
  - .agents/tasks/ep38-backup/plan.md
- **Note:** Production restore is always refused by the tools; the approver is a named open question.

## EP39

### EP-39 Security and data protection

#### OQ-EP39-01

- **Question:** D10 is decided (India region) for the system's own hosting. Must every outside tool that holds personal data, backups or logs also keep them in India?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-39-security-and-data-protection.md §17; docs/stories/EP-39-stories.md "Open questions affecting these stories" (EP-39-S9)
  - .agents/tasks/ep39-security/plan.md
- **Note:** Plan default: recorded in docs only (FU-107).

#### OQ-EP39-02

- **Question:** What rate limits apply to sign-in attempts, reset-link requests, wrong edit-token entries and the general API?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-39-security-and-data-protection.md §17; docs/stories/EP-39-stories.md "Open questions affecting these stories" (EP-39-S2, S3)
- **Answer:** General API limit: 300 requests per signed-in user and 1,200 per client address per 60 seconds (`readHealth` exempt), provisional, tune in staging. Sign-in and reset limits keep the EP-04 defaults; the edit-token entry limit is set by EP-25.
- **Decided by / when:** User, "yes" to the recommendation (EP-39 planning)
- **Decided in:** `.agents/tasks/ep39-security/plan.md`
- **Note:** Values are marked provisional.

#### OQ-EP39-03

- **Question:** How often is the access review run?
- **Status:** Answered
- **Sources:**
  - docs/epics/EP-39-security-and-data-protection.md §17; docs/stories/EP-39-stories.md "Open questions affecting these stories" (EP-39-S12)
- **Answer:** Every 90 days (`ACCESS_REVIEW_INTERVAL_DAYS=90`); the first is due 90 days after the reminder job first runs.
- **Decided by / when:** User, "yes" to the recommendation (EP-39 planning)
- **Decided in:** `.agents/tasks/ep39-security/plan.md`

#### OQ-EP39-04

- **Question:** Who carries out the penetration test, and when?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-39-security-and-data-protection.md §17; docs/stories/EP-39-stories.md "Open questions affecting these stories" (EP-39-S15)
  - .agents/tasks/ep39-security/plan.md
  - docs/followups.md
- **Note:** To be recorded in docs/setup/pen-test.md once known.

#### OQ-EP39-05

- **Question:** Is a ticked-by-default consent box acceptable, or must staff ask each time?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-39-security-and-data-protection.md §17; docs/stories/EP-39-stories.md "Open questions affecting these stories" (EP-39-S4)
  - .agents/tasks/ep39-security/plan.md
  - .agents/tasks/ep17-customer-master/plan.md
- **Note:** Plan default: the box stays unticked (EP-17 decision 6). Not an owner decision.

#### OQ-EP39-06

- **Question:** How long may a deletion request take, and who may make one on the customer's behalf?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-39-security-and-data-protection.md §17; docs/stories/EP-39-stories.md "Open questions affecting these stories" (EP-39-S7, S8)
  - .agents/tasks/ep39-security/plan.md
- **Note:** No rule added; the server records `received_via` and `recorded_by` only.

#### OQ-EP39-07

- **Question:** Do karigar phone numbers and staff phone numbers fall under the same deletion rules?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-39-security-and-data-protection.md §17; docs/stories/EP-39-stories.md "Open questions affecting these stories" (EP-39-S7, S9)
  - .agents/tasks/ep39-security/plan.md
- **Note:** Plan default: deletion requests are for customers only.

## EP40

### EP-40 Automated testing

#### OQ-EP40-01

- **Question:** Which end-to-end flows are required before launch, and which can follow?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-40-automated-testing.md §17; docs/stories/EP-40-stories.md "Open questions affecting these stories" (EP-40-S12)
  - docs/followups.md FU-021
  - .agents/tasks/ep40-testing/plan.md
- **Note:** Vitest is used in packages/web; a browser runner for S12 is not chosen.

#### OQ-EP40-02

- **Question:** What test tooling is used for the web app and the karigar web app?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-40-automated-testing.md §17; docs/stories/EP-40-stories.md "Open questions affecting these stories" (EP-40-S1, S10, S12)
  - docs/followups.md FU-021
  - .agents/tasks/ep40-testing/plan.md
- **Note:** Vitest is used in packages/web; a browser runner for S12 is not chosen.

## EP41

### EP-41 Launch and data migration

#### OQ-EP41-01

- **Question:** Does existing stock enter as in-stock directly, or does it pass the match gate or an owner check first?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-41-launch-and-data-migration.md §17; docs/stories/EP-41-stories.md "Open questions affecting these stories" (EP-41-S4)
- **Note:** EP-41 not built. Where a default is described (register weights imported as recorded, in-stock via an import transition), it is a story proposal.

#### OQ-EP41-02

- **Question:** Is existing stock re-weighed at import, or are register weights trusted?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-41-launch-and-data-migration.md §17; docs/stories/EP-41-stories.md "Open questions affecting these stories" (EP-41-S4)
- **Note:** EP-41 not built. Where a default is described (register weights imported as recorded, in-stock via an import transition), it is a story proposal.

#### OQ-EP41-03

- **Question:** How long is the parallel run, and who decides it has passed?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-41-launch-and-data-migration.md §17; docs/stories/EP-41-stories.md "Open questions affecting these stories" (EP-41-S10, S12, S14)
- **Note:** EP-41 not built. Where a default is described (register weights imported as recorded, in-stock via an import transition), it is a story proposal.

#### OQ-EP41-04

- **Question:** Which customer records have proof of WhatsApp consent?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-41-launch-and-data-migration.md §17; docs/stories/EP-41-stories.md "Open questions affecting these stories" (EP-41-S3)
- **Note:** EP-41 not built. Where a default is described (register weights imported as recorded, in-stock via an import transition), it is a story proposal.

#### OQ-EP41-05

- **Question:** In which spoken language is each karigar trained? The app itself is English only in v1 (G2 resolved; other languages in EP-44).
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-41-launch-and-data-migration.md §17; docs/stories/EP-41-stories.md "Open questions affecting these stories" (EP-41-S2, S11)
- **Note:** EP-41 not built. Where a default is described (register weights imported as recorded, in-stock via an import transition), it is a story proposal.

## EP42

### EP-42 Pricing

#### OQ-EP42-01

- **Question:** UX-SPEC §7 Q1: where does the gold rate come from: a provider, the owner each morning, or both?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-42-pricing.md §17; docs/stories/EP-42-stories.md "Open questions affecting these stories" (EP-42-S4, S5, S7)
- **Note:** Pricing (EP-42) is deferred; the story set is not built until the owner signs off.

#### OQ-EP42-02

- **Question:** Is the rate per purity (22K, 18K) or one rate converted by purity?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-42-pricing.md §17; docs/stories/EP-42-stories.md "Open questions affecting these stories" (EP-42-S4, S7, S8, S12)
- **Note:** Pricing (EP-42) is deferred; the story set is not built until the owner signs off.

#### OQ-EP42-03

- **Question:** What is the piece value formula: pure gold × rate only, or also making charges, stone value and tax?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-42-pricing.md §17; docs/stories/EP-42-stories.md "Open questions affecting these stories" (EP-42-S8, S9, S10, S12)
- **Note:** Pricing (EP-42) is deferred; the story set is not built until the owner signs off.

#### OQ-EP42-04

- **Question:** Is a piece's value fixed at tagging, or recomputed at each day's rate?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-42-pricing.md §17; docs/stories/EP-42-stories.md "Open questions affecting these stories" (EP-42-S8, S9)
- **Note:** Pricing (EP-42) is deferred; the story set is not built until the owner signs off.

#### OQ-EP42-05

- **Question:** In which unit is money stored (paise or rupees), and how is it rounded?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-42-pricing.md §17; docs/stories/EP-42-stories.md "Open questions affecting these stories" (EP-42-S1, S8, S10)
- **Note:** Pricing (EP-42) is deferred; the story set is not built until the owner signs off.

#### OQ-EP42-06

- **Question:** Is the invoice amount typed from the external billing book or computed by the app?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-42-pricing.md §17; docs/stories/EP-42-stories.md "Open questions affecting these stories" (EP-42-S11)
- **Note:** Pricing (EP-42) is deferred; the story set is not built until the owner signs off.

#### OQ-EP42-07

- **Question:** Who sees values: owner only, or staff too?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-42-pricing.md §17; docs/stories/EP-42-stories.md "Open questions affecting these stories" (EP-42-S6, S7, S9, S11, S13)
- **Note:** Pricing (EP-42) is deferred; the story set is not built until the owner signs off.

#### OQ-EP42-08

- **Question:** Does the catalogue share ever show a price to customers?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-42-pricing.md §17; docs/stories/EP-42-stories.md "Open questions affecting these stories"
- **Note:** Pricing (EP-42) is deferred; the story set is not built until the owner signs off.

## EP43

### EP-43 Staff gamification

#### OQ-EP43-01

- **Question:** What do the scoring rules count: pieces, stock-outs, pure gold, leads converted, or a mix (SCOPE-ANALYSIS §7 defers this)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-43-staff-gamification.md §17; docs/stories/EP-43-stories.md "Open questions affecting these stories" (EP-43-S6, S7)
- **Note:** EP-43 (Later) not built.

#### OQ-EP43-02

- **Question:** Is a score ever based on value, once EP-42 is on?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-43-staff-gamification.md §17; docs/stories/EP-43-stories.md "Open questions affecting these stories" (EP-43-S6)
- **Note:** EP-43 (Later) not built.

#### OQ-EP43-03

- **Question:** Who sees the leaderboard: the owner only, or all staff?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-43-staff-gamification.md §17; docs/stories/EP-43-stories.md "Open questions affecting these stories" (EP-43-S9, S10)
- **Note:** EP-43 (Later) not built.

#### OQ-EP43-04

- **Question:** What periods does the leaderboard use (week, month, festival season)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-43-staff-gamification.md §17; docs/stories/EP-43-stories.md "Open questions affecting these stories" (EP-43-S3, S8)
- **Note:** EP-43 (Later) not built.

#### OQ-EP43-05

- **Question:** Does a scrap count toward performance (SCOPE-ANALYSIS §3 calls scrap "a second sale type")?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-43-staff-gamification.md §17; docs/stories/EP-43-stories.md "Open questions affecting these stories" (EP-43-S2)
- **Note:** EP-43 (Later) not built.

#### OQ-EP43-06

- **Question:** Does the owner's own selling count, given "No sales counted" today?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-43-staff-gamification.md §17; docs/stories/EP-43-stories.md "Open questions affecting these stories" (EP-43-S3, S5)
- **Note:** EP-43 (Later) not built.

#### OQ-EP43-07

- **Question:** Are wishes sent, leads handled or parcels tagged part of performance, or only sales?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-43-staff-gamification.md §17; docs/stories/EP-43-stories.md "Open questions affecting these stories" (EP-43-S6)
- **Note:** EP-43 (Later) not built.

## EP44

### EP-44 Localisation

#### OQ-EP44-01

- **Question:** Which languages: Tamil and Hindi as on mockups 09 and 24, others, or a different set (UX-SPEC §7 Q4)?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-44-localisation.md §17; docs/stories/EP-44-stories.md "Open questions affecting these stories" (EP-44-S1, S6)
- **Note:** EP-44 (Later) not built; v1 is English only.

#### OQ-EP44-02

- **Question:** Which screens: the karigar phone only, or staff and owner screens too?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-44-localisation.md §17; docs/stories/EP-44-stories.md "Open questions affecting these stories" (EP-44-S2, S9)
- **Note:** EP-44 (Later) not built; v1 is English only.

#### OQ-EP44-03

- **Question:** Which WhatsApp messages need translated templates, and does a customer get a language preference?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-44-localisation.md §17; docs/stories/EP-44-stories.md "Open questions affecting these stories" (EP-44-S10, S11)
- **Note:** EP-44 (Later) not built; v1 is English only.

#### OQ-EP44-04

- **Question:** Are weights shown with Latin digits in every language, or with the language's own digits?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-44-localisation.md §17; docs/stories/EP-44-stories.md "Open questions affecting these stories" (EP-44-S5)
- **Note:** EP-44 (Later) not built; v1 is English only.

#### OQ-EP44-05

- **Question:** Who translates and approves the texts, and who keeps them up to date when screens change?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-44-localisation.md §17; docs/stories/EP-44-stories.md "Open questions affecting these stories" (EP-44-S7, S10, S12)
- **Note:** EP-44 (Later) not built; v1 is English only.

#### OQ-EP44-06

- **Question:** Is the language a per-user setting only, or also a per-device setting for shared shop devices?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-44-localisation.md §17; docs/stories/EP-44-stories.md "Open questions affecting these stories" (EP-44-S1, S8, S9)
- **Note:** EP-44 (Later) not built; v1 is English only.

## EP45

### EP-45 Shop setup wizard

#### OQ-EP45-01

- **Question:** Setup key: confirm that a one-time key from environment configuration is acceptable as the guard for steps 1 and 2 (proposed).
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-45-shop-setup-wizard.md §17; docs/stories/EP-45-stories.md "Open questions affecting these stories" (EP-45-S1, S2, S3)
- **Note:** EP-45 not built. The epic marks each with a proposed answer (optional GSTIN, shop settings page after setup, account only for karigars).

#### OQ-EP45-02

- **Question:** Is GSTIN required, or optional for a shop that is not yet registered? (Proposed: optional, format-checked when given.)
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-45-shop-setup-wizard.md §17; docs/stories/EP-45-stories.md "Open questions affecting these stories" (EP-45-S2)
- **Note:** EP-45 not built. The epic marks each with a proposed answer (optional GSTIN, shop settings page after setup, account only for karigars).

#### OQ-EP45-03

- **Question:** Opening hours: are they used by the lead timer (A2: shop hours or clock hours), or only stored for display until A2 is answered?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-45-shop-setup-wizard.md §17; docs/stories/EP-45-stories.md "Open questions affecting these stories" (EP-45-S6)
- **Note:** EP-45 not built. The epic marks each with a proposed answer (optional GSTIN, shop settings page after setup, account only for karigars).

#### OQ-EP45-04

- **Question:** Can the owner change the shop details (name, address, GSTIN, logo) after setup, and on which screen? (Proposed: on the shop settings page, EP-13; not designed.)
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-45-shop-setup-wizard.md §17; docs/stories/EP-45-stories.md "Open questions affecting these stories" (EP-45-S2)
- **Note:** EP-45 not built. The epic marks each with a proposed answer (optional GSTIN, shop settings page after setup, account only for karigars).

#### OQ-EP45-05

- **Question:** Should step 5 also create the karigar master record (specialty, allowance), or only the karigar's user account? (Proposed: account only; the record is added on `karigars`, EP-16.)
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-45-shop-setup-wizard.md §17; docs/stories/EP-45-stories.md "Open questions affecting these stories" (EP-45-S7)
- **Note:** EP-45 not built. The epic marks each with a proposed answer (optional GSTIN, shop settings page after setup, account only for karigars).

## EP46
### EP-46 On approval
#### OQ-EP46-01
- **Question:** Does "within 1 hour the owner needs to approve" mean one extra notice after 60 minutes, or a repeating one?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-46-on-approval.md §17; docs/stories/EP-46-stories.md (EP-46-S6)
- **Note:** Built as one extra notice 60 minutes after a held return, once per line, not repeating. FU-EP46-06 if the owner wants repeats. A built default is not an answer.
#### OQ-EP46-02
- **Question:** Which owner actions on a held return are allowed?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-46-on-approval.md §17; docs/stories/EP-46-stories.md (EP-46-S6)
- **Note:** Built: accept the piece into stock, or do not accept it (the customer keeps it and staff weigh again). No weight edit and no scrap from here. A built default is not an answer.
#### OQ-EP46-03
- **Question:** What tolerance makes a returned weight match the tag?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-46-on-approval.md §17; docs/stories/EP-46-stories.md (EP-46-S5)
- **Note:** Built: half the readability of the return scale plus half that of the scale the piece was tagged on (the parcel gate rule); a gap of zero always matches. A built default is not an answer.
#### OQ-EP46-04
- **Question:** Should the HUID print on the memo?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-46-on-approval.md §17; docs/stories/EP-46-stories.md (EP-46-S3)
- **Note:** Built: it prints under the item name when the piece has one. A built default is not an answer.
#### OQ-EP46-05
- **Question:** Should the customer be told on WhatsApp about a memo?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-46-on-approval.md §17; docs/stories/EP-46-stories.md (EP-46-S12)
- **Note:** Built: no. Customers are not notified (FU-EP46-04; no approved template). A built default is not an answer.
#### OQ-EP46-06
- **Question:** How often is the overdue notice sent?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-46-on-approval.md §17; docs/stories/EP-46-stories.md (EP-46-S9)
- **Note:** Built: once per memo (`overdue_notified_at`); the Decisions card stays red every day it is overdue. A memo due today is overdue from the next shop day. A built default is not an answer.
#### OQ-EP46-07
- **Question:** Are past due dates accepted on a new memo?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-46-on-approval.md §17; docs/stories/EP-46-stories.md (EP-46-S1)
- **Note:** Built: any valid date is accepted, including a past one (the user said the due date is flexible). A built default is not an answer.
#### OQ-EP46-08
- **Question:** Does a memo sale convert a lead or link the piece to a lead line?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-46-on-approval.md §17; docs/stories/EP-46-stories.md (EP-46-S7, S10)
- **Note:** Built: no. The lead state is unchanged and no lead line is linked. A built default is not an answer.
#### OQ-EP46-09
- **Question:** Where do the shop address and phone on the memo come from?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-46-on-approval.md §17; docs/stories/EP-46-stories.md (EP-46-S3)
- **Note:** Built: address and GSTIN print from the `shops` row. No phone is stored, so the memo has no shop phone line (FU-EP46-03). EP-45 owns shop details. A built default is not an answer.
#### OQ-EP46-10
- **Question:** Is gold on approval counted in the custody and gold-location reads?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-46-on-approval.md §17; docs/stories/EP-46-stories.md (EP-46-S13)
- **Note:** Built: no, those reads do not include pieces on approval yet (FU-EP46-01). A built default is not an answer.
#### OQ-EP46-11
- **Question:** Must the lead on a memo belong to the memo customer?
- **Status:** Unanswered
- **Sources:**
  - docs/epics/EP-46-on-approval.md §17; docs/stories/EP-46-stories.md (EP-46-S10)
- **Note:** Built: the lead only has to be open for routing. It is not compared with the memo customer, so the printout can show a lead code beside a different customer. A built default is not an answer.
## Source coverage

Every file matched by the "open question" scan, with the entries that cite it. Files with no direct citation carry a note.

| File | Entries |
| --- | --- |
| `.agents/tasks/d1-option-c/report.md` | OQ-X-01 |
| `.agents/tasks/docs-d5-d6/report.md` | OQ-X-11 |
| `.agents/tasks/docs-d5-d6/review.md` | Reports of the D5/D6 documentation pass; the installability question is in OQ-EP20. |
| `.agents/tasks/ep08-frontend-finish/plan.md` | OQ-EP08-01, OQ-EP08-02 |
| `.agents/tasks/ep08-frontend/plan.md` | OQ-EP08-02 |
| `.agents/tasks/ep11-notifications/plan.md` | OQ-X-09, OQ-X-16, OQ-X-22, OQ-EP11-02, OQ-EP11-03, OQ-EP11-04 |
| `.agents/tasks/ep12-whatsapp/plan.md` | 9 entries (OQ-X-16, OQ-X-17, OQ-X-47, OQ-X-50, OQ-X-61, OQ-EP12-01, …) |
| `.agents/tasks/ep12-whatsapp/task-ep12-whatsapp/features/FEAT-001.json` | Task notes of the EP-12 build that mention the plan's open-question handling; see OQ-X D8 and the EP-12 entries. |
| `.agents/tasks/ep12-whatsapp/task-ep12-whatsapp/features/FEAT-002.json` | Task notes of the EP-12 build that mention the plan's open-question handling; see OQ-X D8 and the EP-12 entries. |
| `.agents/tasks/ep12-whatsapp/task-ep12-whatsapp/features/FEAT-003.json` | Task notes of the EP-12 build that mention the plan's open-question handling; see OQ-X D8 and the EP-12 entries. |
| `.agents/tasks/ep14-scale-registry/plan.md` | OQ-X-18, OQ-EP14-05 |
| `.agents/tasks/ep17-customer-master/plan.md` | OQ-EP17-02, OQ-EP39-05, OQ-EP17-04 |
| `.agents/tasks/ep20-karigar-portal/plan.md` | OQ-X-44, OQ-X-46, OQ-EP20-01, OQ-EP20-02 |
| `.agents/tasks/ep38-backup/plan.md` | OQ-EP38-02, OQ-EP38-03, OQ-EP38-06 |
| `.agents/tasks/ep39-security/plan.md` | 10 entries (OQ-X-38, OQ-X-52, OQ-EP12-02, OQ-EP39-01, OQ-EP39-02, OQ-EP39-03, …) |
| `.agents/tasks/ep39-security/task-ep39-security/context.json` | Pointer to the EP-39 plan section "Open questions"; see the EP-39 entries. |
| `.agents/tasks/ep40-testing/plan.md` | OQ-X-40, OQ-EP40-01, OQ-EP40-02 |
| `.agents/tasks/jewelops---jewellery-enterprise-suite-ep04-auth-2026-11-21/plan.md` | OQ-EP04-04 |
| `.agents/tasks/jewelops---jewellery-enterprise-suite-ep04-auth-2026-11-21/pr-body.md` | OQ-EP04-01, OQ-EP04-02 |
| `.agents/tasks/jewelops---jewellery-enterprise-suite-ep07-live-2026-11-22/plan.md` | OQ-X-07, OQ-EP07-02 |
| `.agents/tasks/jewelops---jewellery-enterprise-suite-ep37-observability/plan.md` | OQ-EP37-01, OQ-EP37-02, OQ-EP37-03, OQ-EP37-04, OQ-EP37-05, OQ-EP37-06 |
| `.agents/tasks/jewelops---jewellery-enterprise-suite-ep37-observability/task-ep37-observability/context.json` | EP-37 plan and task notes; answers recorded in OQ-EP37 entries. |
| `.agents/tasks/jewelops---jewellery-enterprise-suite-ep37-observability/task-ep37-observability/task.json` | EP-37 plan and task notes; answers recorded in OQ-EP37 entries. |
| `.agents/tasks/jgd-epics-g1-g2-2026-11-13/coder-notes.md` | OQ-X-58, OQ-X-59, OQ-X-60 |
| `.agents/tasks/jgd-owner-decisions-d4-d7/e_ep05.py` | Edit scripts, verification logs and reports of the D4-D7 documentation pass. They quote or move open-question text but add no new question; the decisions they apply are in OQ-X D4, D7. The review (review.md, review.json) raised the location-ID and EP-16 provenance points (OQ-X). |
| `.agents/tasks/jgd-owner-decisions-d4-d7/e_ep11.py` | Edit scripts, verification logs and reports of the D4-D7 documentation pass. They quote or move open-question text but add no new question; the decisions they apply are in OQ-X D4, D7. The review (review.md, review.json) raised the location-ID and EP-16 provenance points (OQ-X). |
| `.agents/tasks/jgd-owner-decisions-d4-d7/e_ep39.py` | Edit scripts, verification logs and reports of the D4-D7 documentation pass. They quote or move open-question text but add no new question; the decisions they apply are in OQ-X D4, D7. The review (review.md, review.json) raised the location-ID and EP-16 provenance points (OQ-X). |
| `.agents/tasks/jgd-owner-decisions-d4-d7/e_ep40_41.py` | Edit scripts, verification logs and reports of the D4-D7 documentation pass. They quote or move open-question text but add no new question; the decisions they apply are in OQ-X D4, D7. The review (review.md, review.json) raised the location-ID and EP-16 provenance points (OQ-X). |
| `.agents/tasks/jgd-owner-decisions-d4-d7/e_loc.py` | Edit scripts, verification logs and reports of the D4-D7 documentation pass. They quote or move open-question text but add no new question; the decisions they apply are in OQ-X D4, D7. The review (review.md, review.json) raised the location-ID and EP-16 provenance points (OQ-X). |
| `.agents/tasks/jgd-owner-decisions-d4-d7/e_st5.py` | Edit scripts, verification logs and reports of the D4-D7 documentation pass. They quote or move open-question text but add no new question; the decisions they apply are in OQ-X D4, D7. The review (review.md, review.json) raised the location-ID and EP-16 provenance points (OQ-X). |
| `.agents/tasks/jgd-owner-decisions-d4-d7/e_st6.py` | Edit scripts, verification logs and reports of the D4-D7 documentation pass. They quote or move open-question text but add no new question; the decisions they apply are in OQ-X D4, D7. The review (review.md, review.json) raised the location-ID and EP-16 provenance points (OQ-X). |
| `.agents/tasks/jgd-owner-decisions-d4-d7/ep04_head.md` | Edit scripts, verification logs and reports of the D4-D7 documentation pass. They quote or move open-question text but add no new question; the decisions they apply are in OQ-X D4, D7. The review (review.md, review.json) raised the location-ID and EP-16 provenance points (OQ-X). |
| `.agents/tasks/jgd-owner-decisions-d4-d7/ep04_s11_s13.md` | Edit scripts, verification logs and reports of the D4-D7 documentation pass. They quote or move open-question text but add no new question; the decisions they apply are in OQ-X D4, D7. The review (review.md, review.json) raised the location-ID and EP-16 provenance points (OQ-X). |
| `.agents/tasks/jgd-owner-decisions-d4-d7/out1.txt` | Edit scripts, verification logs and reports of the D4-D7 documentation pass. They quote or move open-question text but add no new question; the decisions they apply are in OQ-X D4, D7. The review (review.md, review.json) raised the location-ID and EP-16 provenance points (OQ-X). |
| `.agents/tasks/jgd-owner-decisions-d4-d7/report.md` | Edit scripts, verification logs and reports of the D4-D7 documentation pass. They quote or move open-question text but add no new question; the decisions they apply are in OQ-X D4, D7. The review (review.md, review.json) raised the location-ID and EP-16 provenance points (OQ-X). |
| `.agents/tasks/jgd-owner-decisions-d4-d7/review.json` | Edit scripts, verification logs and reports of the D4-D7 documentation pass. They quote or move open-question text but add no new question; the decisions they apply are in OQ-X D4, D7. The review (review.md, review.json) raised the location-ID and EP-16 provenance points (OQ-X). |
| `.agents/tasks/jgd-owner-decisions-d4-d7/review.md` | OQ-X-08, OQ-X-13, OQ-X-14, OQ-X-15 |
| `.agents/tasks/jgd-owner-decisions-d4-d7/verify-output-final.txt` | Edit scripts, verification logs and reports of the D4-D7 documentation pass. They quote or move open-question text but add no new question; the decisions they apply are in OQ-X D4, D7. The review (review.md, review.json) raised the location-ID and EP-16 provenance points (OQ-X). |
| `.agents/tasks/jgd-owner-decisions-d4-d7/verify-output.txt` | Edit scripts, verification logs and reports of the D4-D7 documentation pass. They quote or move open-question text but add no new question; the decisions they apply are in OQ-X D4, D7. The review (review.md, review.json) raised the location-ID and EP-16 provenance points (OQ-X). |
| `.env.example` | OQ-EP38-03 |
| `docs/decisions/D5-D6-karigar-app.md` | OQ-X-11, OQ-X-12, OQ-EP20-01 |
| `docs/decisions/tenancy-and-branches.md` | OQ-X-13, OQ-X-14 |
| `docs/epics/EP-05-users-roles-and-permissions.md` | 7 entries (OQ-X-08, OQ-X-13, OQ-X-15, OQ-X-33, OQ-X-41, OQ-EP05-01, …) |
| `docs/epics/EP-08-front-end-production-foundation.md` | OQ-X-07, OQ-X-12, OQ-X-13, OQ-EP03-02, OQ-EP08-01, OQ-EP08-02 |
| `docs/epics/EP-14-scale-registry.md` | 7 entries (OQ-X-18, OQ-X-29, OQ-X-39, OQ-EP14-01, OQ-EP14-02, OQ-EP14-03, …) |
| `docs/epics/EP-15-reference-data.md` | 8 entries (OQ-X-49, OQ-EP15-01, OQ-EP15-02, OQ-EP15-03, OQ-EP15-04, OQ-EP15-05, …) |
| `docs/epics/EP-35-reports.md` | 9 entries (OQ-X-13, OQ-X-34, OQ-X-35, OQ-X-53, OQ-EP35-01, OQ-EP35-02, …) |
| `docs/epics/EP-36-scale-and-printer-hardware.md` | 8 entries (OQ-X-39, OQ-EP36-01, OQ-EP36-02, OQ-EP36-03, OQ-EP36-04, OQ-EP36-05, …) |
| `docs/epics/EP-41-launch-and-data-migration.md` | 10 entries (OQ-X-13, OQ-X-30, OQ-X-43, OQ-X-53, OQ-EP14-01, OQ-EP41-01, …) |
| `docs/epics/README.md` | 25 entries (OQ-X-01, OQ-X-05, OQ-X-06, OQ-X-07, OQ-X-08, OQ-X-09, …) |
| `docs/followups.md` | 52 entries (OQ-X-07, OQ-X-09, OQ-X-10, OQ-X-27, OQ-X-30, OQ-X-31, …) |
| `docs/setup/backup.md` | OQ-EP38-01, OQ-EP38-02, OQ-EP38-03, OQ-EP38-04, OQ-EP38-06 |
| `docs/setup/customers.md` | OQ-EP17-04 |
| `docs/setup/live.md` | OQ-X-07, OQ-EP07-01, OQ-EP07-02 |
| `docs/setup/restore-drill.md` | OQ-EP38-02, OQ-EP38-04, OQ-EP38-06 |
| `docs/stories/ALL-STORIES.md` | Concatenation of every stories file; its questions are the same as the per-epic files. |
| `docs/stories/EP-01-stories.md` | 7 entries (OQ-X-05, OQ-X-20, OQ-EP01-01, OQ-EP01-02, OQ-EP01-03, OQ-EP01-04, …) |
| `docs/stories/EP-02-stories.md` | 10 entries (OQ-X-05, OQ-X-13, OQ-X-39, OQ-X-43, OQ-X-44, OQ-EP01-02, …) |
| `docs/stories/EP-03-stories.md` | OQ-X-05, OQ-EP02-02, OQ-EP03-01, OQ-EP03-02, OQ-EP03-03 |
| `docs/stories/EP-04-stories.md` | OQ-X-08, OQ-X-09, OQ-EP04-01, OQ-EP04-02, OQ-EP04-03, OQ-EP04-04 |
| `docs/stories/EP-05-stories.md` | 8 entries (OQ-X-08, OQ-X-13, OQ-X-15, OQ-X-33, OQ-X-41, OQ-EP05-01, …) |
| `docs/stories/EP-06-stories.md` | 7 entries (OQ-X-41, OQ-X-52, OQ-EP06-01, OQ-EP06-02, OQ-EP06-03, OQ-EP06-04, …) |
| `docs/stories/EP-07-stories.md` | OQ-X-07, OQ-X-12, OQ-X-13, OQ-X-57, OQ-EP07-01, OQ-EP07-02 |
| `docs/stories/EP-08-stories.md` | OQ-X-07, OQ-X-12, OQ-X-13, OQ-EP03-02, OQ-EP08-01, OQ-EP08-02 |
| `docs/stories/EP-09-stories.md` | OQ-X-05, OQ-X-38, OQ-X-46, OQ-EP09-01, OQ-EP09-02, OQ-EP09-03 |
| `docs/stories/EP-10-stories.md` | OQ-X-21, OQ-X-47, OQ-X-57, OQ-EP10-01, OQ-EP10-02 |
| `docs/stories/EP-11-stories.md` | 10 entries (OQ-X-09, OQ-X-16, OQ-X-22, OQ-X-41, OQ-X-51, OQ-X-57, …) |
| `docs/stories/EP-12-stories.md` | 9 entries (OQ-X-16, OQ-X-17, OQ-X-47, OQ-X-50, OQ-X-61, OQ-EP12-01, …) |
| `docs/stories/EP-13-stories.md` | 10 entries (OQ-X-13, OQ-X-21, OQ-X-22, OQ-X-35, OQ-X-41, OQ-X-42, …) |
| `docs/stories/EP-14-stories.md` | 7 entries (OQ-X-18, OQ-X-29, OQ-X-39, OQ-EP14-01, OQ-EP14-02, OQ-EP14-03, …) |
| `docs/stories/EP-15-stories.md` | 8 entries (OQ-X-49, OQ-EP15-01, OQ-EP15-02, OQ-EP15-03, OQ-EP15-04, OQ-EP15-05, …) |
| `docs/stories/EP-16-stories.md` | 8 entries (OQ-X-08, OQ-X-15, OQ-X-26, OQ-X-34, OQ-EP05-02, OQ-EP16-01, …) |
| `docs/stories/EP-17-stories.md` | 9 entries (OQ-X-13, OQ-X-37, OQ-X-43, OQ-X-49, OQ-X-52, OQ-EP17-01, …) |
| `docs/stories/EP-18-stories.md` | 9 entries (OQ-X-13, OQ-X-26, OQ-X-27, OQ-X-30, OQ-X-31, OQ-X-39, …) |
| `docs/stories/EP-19-stories.md` | 10 entries (OQ-X-13, OQ-X-15, OQ-X-26, OQ-X-27, OQ-X-34, OQ-X-39, …) |
| `docs/stories/EP-20-stories.md` | 7 entries (OQ-X-08, OQ-X-11, OQ-X-12, OQ-X-44, OQ-X-46, OQ-EP20-01, …) |
| `docs/stories/EP-21-stories.md` | 8 entries (OQ-X-13, OQ-X-18, OQ-X-28, OQ-X-44, OQ-X-45, OQ-EP15-04, …) |
| `docs/stories/EP-22-stories.md` | OQ-X-13, OQ-X-23, OQ-X-35, OQ-EP15-05, OQ-EP22-01 |
| `docs/stories/EP-23-stories.md` | 10 entries (OQ-X-25, OQ-X-27, OQ-X-28, OQ-X-29, OQ-X-34, OQ-X-39, …) |
| `docs/stories/EP-24-stories.md` | 8 entries (OQ-X-13, OQ-X-52, OQ-X-57, OQ-EP24-01, OQ-EP24-02, OQ-EP24-03, …) |
| `docs/stories/EP-25-stories.md` | 8 entries (OQ-X-17, OQ-X-23, OQ-X-48, OQ-X-61, OQ-EP25-01, OQ-EP25-02, …) |
| `docs/stories/EP-26-stories.md` | OQ-X-13, OQ-X-23, OQ-X-33, OQ-X-43, OQ-EP26-01, OQ-EP26-02 |
| `docs/stories/EP-27-stories.md` | 10 entries (OQ-X-24, OQ-X-31, OQ-X-32, OQ-X-35, OQ-X-57, OQ-EP22-01, …) |
| `docs/stories/EP-28-stories.md` | 8 entries (OQ-X-13, OQ-X-21, OQ-X-22, OQ-X-36, OQ-X-55, OQ-X-57, …) |
| `docs/stories/EP-29-stories.md` | 11 entries (OQ-X-16, OQ-X-17, OQ-X-36, OQ-X-47, OQ-EP09-01, OQ-EP29-01, …) |
| `docs/stories/EP-30-stories.md` | OQ-X-17, OQ-X-23, OQ-EP30-01, OQ-EP30-02, OQ-EP30-03, OQ-EP30-04 |
| `docs/stories/EP-31-stories.md` | OQ-X-13, OQ-X-43, OQ-X-51, OQ-EP31-01, OQ-EP31-02, OQ-EP31-03 |
| `docs/stories/EP-32-stories.md` | 8 entries (OQ-X-13, OQ-X-21, OQ-X-22, OQ-X-34, OQ-X-35, OQ-X-48, …) |
| `docs/stories/EP-33-stories.md` | 7 entries (OQ-X-17, OQ-X-41, OQ-X-50, OQ-EP13-02, OQ-EP33-01, OQ-EP33-02, …) |
| `docs/stories/EP-34-stories.md` | 8 entries (OQ-X-17, OQ-X-35, OQ-X-38, OQ-X-43, OQ-X-47, OQ-X-49, …) |
| `docs/stories/EP-35-stories.md` | 11 entries (OQ-X-13, OQ-X-34, OQ-X-35, OQ-X-45, OQ-X-47, OQ-X-53, …) |
| `docs/stories/EP-36-stories.md` | 8 entries (OQ-X-39, OQ-EP36-01, OQ-EP36-02, OQ-EP36-03, OQ-EP36-04, OQ-EP36-05, …) |
| `docs/stories/EP-37-stories.md` | OQ-EP37-01, OQ-EP37-02, OQ-EP37-03, OQ-EP37-04, OQ-EP37-05, OQ-EP37-06 |
| `docs/stories/EP-38-stories.md` | OQ-EP38-01, OQ-EP38-02, OQ-EP38-03, OQ-EP38-04, OQ-EP38-05, OQ-EP38-06 |
| `docs/stories/EP-39-stories.md` | 11 entries (OQ-X-38, OQ-X-42, OQ-X-52, OQ-EP12-02, OQ-EP39-01, OQ-EP39-02, …) |
| `docs/stories/EP-40-stories.md` | 7 entries (OQ-X-29, OQ-X-39, OQ-X-40, OQ-X-54, OQ-X-57, OQ-EP40-01, …) |
| `docs/stories/EP-41-stories.md` | 11 entries (OQ-X-13, OQ-X-30, OQ-X-39, OQ-X-43, OQ-X-53, OQ-EP14-01, …) |
| `docs/stories/EP-42-stories.md` | 11 entries (OQ-X-42, OQ-X-43, OQ-X-57, OQ-EP42-01, OQ-EP42-02, OQ-EP42-03, …) |
| `docs/stories/EP-43-stories.md` | 8 entries (OQ-X-33, OQ-EP43-01, OQ-EP43-02, OQ-EP43-03, OQ-EP43-04, OQ-EP43-05, …) |
| `docs/stories/EP-44-stories.md` | OQ-EP44-01, OQ-EP44-02, OQ-EP44-03, OQ-EP44-04, OQ-EP44-05, OQ-EP44-06 |
| `docs/stories/EP-45-stories.md` | 7 entries (OQ-X-09, OQ-X-21, OQ-EP45-01, OQ-EP45-02, OQ-EP45-03, OQ-EP45-04, …) |
| `docs/stories/EP-46-stories.md` | OQ-EP46-01, OQ-EP46-02, OQ-EP46-03, OQ-EP46-04, OQ-EP46-05, OQ-EP46-06, … |
| `docs/ux/mockups/README.md` | Points to UX-REDESIGN-SPEC section 7; see area S. |
| `docs/ux/stitch_ux_design_system_builder/ux_design_90b98e.md` | OQ-S-11 |
| `docs/ux/UX-DESIGN.md` | 10 entries (OQ-X-29, OQ-X-33, OQ-X-48, OQ-X-50, OQ-S-07, OQ-S-11, …) |
| `docs/ux/UX-REDESIGN-SPEC.md` | OQ-X-59, OQ-X-60, OQ-X-61, OQ-S-09, OQ-S-10 |
| `packages/api/src/auth/password-reset.ts` | OQ-EP04-02 |

Files scanned: 107.
