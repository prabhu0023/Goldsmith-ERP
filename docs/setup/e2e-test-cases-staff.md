# Staff end-to-end test cases
A hand-run test plan for the staff account on a local setup: sign in, then walk every staff screen and check each result against the database. Every expected value below was read from the seeded database and the api (commit `44c2fb1`, seed run on 2026-11-28 and moved to the seeding moment) except where a case says it was not run. Setup first: [end-to-end-setup.md](end-to-end-setup.md).
## Where the data you see comes from
Nothing is hard-coded in the page. After sign-in, almost every screen asks the api, and the api reads PostgreSQL:
| What you see | Source |
| --- | --- |
| Leads, Stock, Parcels, Jobs, Customers, Today cards, Stock-out history | The database `goldsmith_dev`, filled by `npm run db:seed` (or by `scripts/setup-local.sh`). The seed loads the web prototype's demo data for the shop "Jai Gulab Dev Jewellers": 11 leads, 92 pieces, 5 parcels, 9 karigar jobs, 8 customers, 8 stock-outs, 3 karigars and 3 staff. |
| Why leads are already "late" | The seed moves demo times to the moment it ran. Time has passed since then, so the 8-hour lead limit is already over for the open leads. |
| A few staff screens: Convert a lead, Order copy to a karigar, Broadcast, Catalogue, Scrap request | Still the prototype in-memory store in the browser, with the seed's demo data. They do not read or write the database yet (`npm run lint` prints the screens that still do this). Treat them as demos, not as test targets. |
To see an empty system you cannot simply skip the seed: a new database has no shop, and in development the only way to create one is the seed (the setup wizard, EP-45, is not built). Wipe and reload demo data with `npm run db:reset && npm run db:seed`; this also deletes users you created, so the account below must be created again.
## Test accounts
| Who | Phone | Role | Password |
| --- | --- | --- | --- |
| `prabhu` (your account) | `8637694168` | staff | the password you set from the activation link |
| Rajesh Verma | `98410 11111` | staff | `counter-2026` |
| Deepak Rao | `98410 22222` | staff | `counter-2026` |
| Sanjay Seth | `98410 33333` | owner | `counter-2026` |
| Vijay Kumar | `98400 40404` | karigar | `counter-2026` |
The account for 8637694168 already exists in your database: name `prabhu`, role staff, status `active`, email `prabhu.govindaraj@gmail.com`. You created it from the owner's Staff screen, and the activation link came from `http://localhost:4000/dev/mailbox` (emails are not sent while `ACCOUNT_EMAIL_MODE` is unset).
To create another staff user: sign in as the owner (Sanjay Seth), open Staff, add a person with name, phone and email, then open `http://localhost:4000/dev/mailbox`, take the link, and set a password (at least 8 characters). Or set one directly in development: `npm run db:dev-password -- "<exact user name>" "<password>"`.
Use a second browser (or a private window) signed in as the owner for the cases that need two people.
## How to check results
Open a SQL prompt on the local database:
```sh
docker exec -it goldsmith-erp-postgres-1 psql -U postgres -d goldsmith_dev
```
Each case has a check query. Watch the api terminal too: every request logs one JSON line with `operation`, `outcome` (`ok`, `refused`, `error`) and the user's role. A rule refusal is `refused`, not a failure of the test.
Cases that write data change the local database. Run them in this order, or reload demo data afterwards.
## Test cases
Pass means every "Expected" line is true. Record the result in the last column of the summary table.
### TC-01 Sign in and sign out
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open `http://localhost:3000` signed out | The sign-in page |
| 2 | Enter phone `8637694168` and a wrong password | "Phone number or password is wrong." |
| 3 | Enter the right password | You land on **Today**. The left menu has Work (Today, Leads, Stock, Stock-out, Parcels, Karigar jobs, Customers) and Outreach (Broadcast, Catalogue). No Decisions, Metal pool, Karigars, Staff, Scales & rules, Shop settings or Security log |
| 4 | Reload the page | Still signed in |
| 5 | Sign out, then press the browser Back button | Back at sign-in; no data shown |
Do not repeat step 2 more than a few times: 5 wrong passwords in a row lock the account for 15 minutes.
Check: `select name, role, status from users where phone = '+918637694168';` returns `prabhu | staff | active`.
### TC-02 Today home
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open Today | Cards in this order: three late-lead cards (LD-2026-207, LD-2026-208, LD-2026-213), "1 more lead is close to or past the limit", a mismatch card for BATCH-2026-044 ("138 mg short"), a stopped-job card for MO-2026-118 (Vijay Kumar), untagged cards for BATCH-2026-043 (9 pieces) and BATCH-2026-045 (5 pieces), and "BATCH-2026-046 is fully tagged and ready to match" |
| 2 | Read the figures | Pure gold on the floor `1847.2000` g, sellable 42, held back 27, pieces out today 0, gold out today `0.0000` g |
| 3 | Search for `TAG-7702` | Chettinad Temple Haram, in stock, gross `36.2000` g, stone `5.0000` g, pure gold `31.2000` g |
| 4 | Click a card's action ("Check it", "Open parcel", "Tag pieces") | The right screen opens for that lead or parcel |
Check: `select status, count(*) from pieces group by 1;` gives `billed 23, draft 14, in_stock 42, with_owner 13`. Sellable 42 is the `in_stock` count; held back 27 is `draft` plus `with_owner`.
### TC-03 Leads list and tabs
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open Leads | Tab counts: Glance 3, Worked 4, All 11 |
| 2 | Glance tab | LD-2026-207 (unreadable photo), LD-2026-208 (Sharma wedding, read automatically), LD-2026-209 (Erode wholesaler bulk chain order). Each says "8 h limit passed · owner told" |
| 3 | Worked tab | LD-2026-210, 211, 212 (being worked) and LD-2026-213 (opened) |
| 4 | All tab | Also LD-2026-201, 202 (converted) and 203, 204 (lost). LD-2026-205, 206 do not exist in the seed |
| 5 | Open a lead | Its detail shows customer, phone, items, needed-by date and note |
Check: `select code, source, state from leads order by code;` matches the lists.
### TC-04 Add a lead by hand
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Leads, then add a lead. Leave "Who is it?" empty and submit | A message that asks for a name; nothing saved |
| 2 | Enter who `Mrs Test`, phone `+91 94440 22189`, add one item (style, quantity, optional weight), "Needed by" a future date, then save | "This becomes a lead straight away"; a new lead appears with the next code, expected `LD-2026-214` |
| 3 | Open it | Source `counter`, your name as the taker |
| 4 | In the owner's browser, open the Leads screen | The new lead is there without a reload (live update) |
Check: `select l.code, l.source, l.state, u.name as taken_by from leads l left join users u on u.id = l.taken_by where l.code = 'LD-2026-214';` and `select kind, actor_name, reference from audit_entries order by at desc limit 3;` shows `lead_created` by `prabhu`.
### TC-05 Work, review and close a lead
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open LD-2026-213 (opened) and start working it | State becomes being worked; the SLA clock stops; the Today card for it disappears |
| 2 | Open LD-2026-207 ("Check it") and Check and keep it | The lead moves out of Glance; Glance count drops from 3 to 2 |
| 3 | Open LD-2026-209 and mark it lost with an empty reason | Refused: "Say why the lead was lost." |
| 4 | Mark it lost with a reason | State `lost`; it appears under All |
| 5 | Try to mark LD-2026-201 (converted) lost | Refused: "A converted lead cannot be marked lost." |
Check: `select code, state, lost_reason from leads where code in ('LD-2026-209','LD-2026-201');` and audit kinds `lead_work_started`, `lead_confirmed`, `lead_lost` for your user.
### TC-06 Customers
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open Customers | 8 seeded customers (CU-001 Meera Iyer, CU-002 Priya Malhotra, CU-003 Arjun & Kavya, CU-004 Ramesh Sharma, and others) |
| 2 | Add a customer with a new phone | Saved with the next `CU-` code; the consent box starts unticked |
| 3 | Add another customer with the same phone | "This number is already a customer" with a link to the existing record |
| 4 | Open a customer, change a field, save | The change shows; reopening it shows the new value |
| 5 | Open the consent history of a customer | Entries newest first, each with a source (`form` or `counter`) |
Check: `select code, name, phone from customers order by code;` and `select kind, source, channel from consent_events order by at desc limit 3;`.
### TC-07 Stock: browse, search and a piece
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open Stock | Totals for the showcase: 42 in stock |
| 2 | Search `TAG-7702` | One piece, in stock |
| 3 | Open the piece | Weights to four decimals, purity, photo if any, history of edits |
| 4 | Search a tag that does not exist, `TAG-0000` | No piece is found. (The sentence "No piece with that tag." is the Stock-out scan field's, TC-09.) |
Check: `select tag_no, name, status, gross_units, stone_units from pieces where tag_no = 'TAG-7702';` shows gross `362000` and stone `50000` units (weights are stored in units of 0.0001 g).
### TC-08 Propose a change to a tag (staff half; the owner decides)
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open a piece in stock (for example TAG-7703) and choose to propose a change | A form with a field list: gross weight, stone weight, stone count, purity, HUID, name; and a reason |
| 2 | Propose `name` = a new name with a reason | An edit code (`ED-...`) and a pending edit; the piece shows an open proposal. The seed already holds open proposals on TAG-8841 and TAG-9012, so pick another piece |
| 3 | Try to apply it yourself | Not possible: only the owner can approve or refuse |
| 4 | As the owner (second browser), open the edit, agree, and read the 6-digit code | In the stub WhatsApp mode the code is printed in the api terminal, not sent to a phone |
| 5 | Owner applies it with the code | The piece's name changes; the proposal is `applied` |
Check: `select p.tag_no, e.field, e.status from piece_edits e join pieces p on p.id = e.piece_id order by e.proposed_at desc limit 1;` and audit kinds `edit_proposed`, `edit_token_sent`, `edit_applied`. Not run end to end here; the operations are documented in [edits.md](edits.md).
### TC-09 Stock-out (a sale)
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open Stock-out and press Record with no tags | "Add the pieces that are leaving." |
| 2 | Add `TAG-7702` | It is listed under "Leaving the floor" with its pure gold |
| 3 | Leave reference and invoice empty and submit | "Enter the reference number." then "Enter the tax invoice number from your billing book." |
| 4 | Fill "Who sold it" (yourself or another active staff member), reference `REF-TEST-1`, invoice `INV-TEST-1`, submit | A new record with the next id, expected `SO-109`; the piece leaves the showcase |
| 5 | Add `TAG-7702` again | "TAG-7702 is not in stock." (it is billed) |
| 6 | Add a draft piece, for example one from BATCH-2026-043 | "<tag> is not in stock." |
| 7 | Open Today again | Sellable count 41, pieces out today 1 |
Check: `select code, billing_ref, invoice_no from stock_outs order by at desc limit 1;`, `select status from pieces where tag_no = 'TAG-7702';` gives `billed`, and audit kinds `stock_out` and `piece_state_changed`. A sale cannot be undone from the app.
### TC-10 Parcels: list, arrival, tagging, check and release
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open Parcels | BATCH-2026-043 (open), 044 (stopped, mismatch), 045 (open), 046 (open, exact). BATCH-2026-041 is released and not listed |
| 2 | Open BATCH-2026-046 ("Match and release") | The verdict is exact; a release button is available |
| 3 | Open BATCH-2026-043 and tag one more piece (kind, name, gross and stone weights, scale) | Progress changes from "N of M tagged" to one more; the piece is a draft |
| 4 | Check a piece: re-weigh equal to the tag, scale agrees, hallmark ticked | The piece is marked checked. A re-weigh that differs is refused |
| 5 | Release BATCH-2026-046 | Its pieces become in stock; the parcel leaves the Parcels list; Today loses the "ready to match" card and the sellable count rises |
| 6 | Open BATCH-2026-044 (stopped) | Staff can see it but cannot clear it; clearing belongs to the owner |
Check: `select code, stage, status, verdict from parcels order by code;` and `select status, count(*) from pieces group by 1;` before and after step 5. Not run end to end here; the rules are in [parcels.md](parcels.md) and [match-gate.md](match-gate.md).
### TC-11 Stop the line (problems)
| Step | Action | Expected |
| --- | --- | --- |
| 1 | On a parcel or job, raise a problem with a note | A `PR-` code; the target is stopped |
| 2 | Open Today | A problem card for it, in the stop tone |
| 3 | Owner browser | The owner gets a notice; only the owner can clear a stopped parcel |
Check: `select code, status from problems order by raised_at desc limit 3;`. PR-101 (job MO-2026-118, raised by Vijay Kumar) is already there from the seed. See [problems.md](problems.md).
### TC-12 Karigar jobs
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open Karigar jobs | 9 jobs by status: sent (MO-2026-125), accepted (122), on bench (115, 118, 119) and handed over (112, 113, 116, 121) |
| 2 | Open MO-2026-118 | It is stopped by a problem (PR-101) and shows the note |
| 3 | On a job that is `ready`, press "Handed over" | A parcel `BATCH-YYYY-NNN` is created at stage 1 |
Check: `select code, status from karigar_jobs order by code;`. The order-copy builder is still the prototype store, so creating a new job from it is not a database test. See [karigar-portal.md](karigar-portal.md).
### TC-13 Permissions: what staff must not do
| Step | Action | Expected |
| --- | --- | --- |
| 1 | While signed in as staff, open `http://localhost:3000/security`, then `/shop-settings`, `/staff-directory` and `/metal-pool` | Each shows Today with the notice "You do not have access to <screen name>. Showing Today." and the address returns to `/` |
| 2 | In a terminal, sign in by curl as staff and call an owner operation (below) | `forbidden` with the sentence "Only the owner can read the security log." |
```sh
curl -s -c /tmp/jar -X POST localhost:4000/api/auth/signIn -H 'content-type: application/json' \
  -d '{"phone":"98410 11111","password":"counter-2026"}'
curl -s -b /tmp/jar -X POST localhost:4000/api/ops/listAuditEntries -H 'content-type: application/json' -d '{"pageSize":2}'
```
Expected answer: `{"code":"forbidden","message":"Only the owner can read the security log."}` (run and confirmed). `listUsers` as staff answers `Only the owner can add staff or change a role.`
### TC-14 Audit trail (owner view)
After TC-04, 05, 06 and 09, sign in as the owner and open the Security log. Expected: one entry per write with your user `prabhu`, the kind (`lead_created`, `lead_work_started`, `lead_lost`, `stock_out`, `customer_onboarded`, ...), a time in IST, and the entity. Entries cannot be edited or deleted: as the app role, `delete from audit_entries` is refused (see [database-backend.md](database-backend.md#audit-log-protection)).
### TC-15 Live updates between two people
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Staff browser on Leads, owner browser on Leads | Both show the same list |
| 2 | In the staff browser add a lead (TC-04) | The owner's list updates within about a second, without a reload |
| 3 | Stop the api (Ctrl+C), watch the web app | A reconnecting or offline state; actions are disabled with a reason |
| 4 | Start the api again | The web app reconnects and refetches |
The live stream is `GET /api/live` (Server-Sent Events); see [live.md](live.md).
### TC-16 Photos and files
| Step | Action | Expected |
| --- | --- | --- |
| 1 | On a lead or a tag, attach a JPEG, PNG or WebP photo under 10 MB | The photo uploads and shows a thumbnail |
| 2 | Try a file over 10 MB, or a `.txt` file | Refused: "The file is larger than 10 MB, the largest allowed." or a type error |
| 3 | Open the photo | A signed link that expires after 15 minutes (`FILE_LINK_TTL_SECONDS`) |
Check: `select code, original_name, content_type from stored_files order by code desc limit 3;`. Needs the object store (`npm run storage:up`).
### TC-17 Karigar view
Sign out and sign in as Vijay Kumar (`98400 40404`, `counter-2026`). Expected: no left menu; one phone screen with Jobs, Gold and Me tabs; the Gold tab shows the gold with him; a staff-only URL gives no data. See [karigar-portal.md](karigar-portal.md).
### TC-18 Notifications and email stub
| Step | Action | Expected |
| --- | --- | --- |
| 1 | As the owner, resend an activation to a user | The api log prints `[mail stub] Set your JGD password to ...` |
| 2 | Open `http://localhost:4000/dev/mailbox` | The email with its link |
| 3 | After setting `ACCOUNT_EMAIL_MODE=gmail` (see [end-to-end-setup.md](end-to-end-setup.md#5-integrations)) | The same email reaches the real inbox |
## Summary sheet
| Case | Area | Result (pass / fail) | Notes |
| --- | --- | --- | --- |
| TC-01 | Sign in and sign out | | |
| TC-02 | Today home | | |
| TC-03 | Leads list and tabs | | |
| TC-04 | Add a lead by hand | | |
| TC-05 | Work, review and close a lead | | |
| TC-06 | Customers | | |
| TC-07 | Stock | | |
| TC-08 | Propose a change to a tag | | |
| TC-09 | Stock-out | | |
| TC-10 | Parcels | | |
| TC-11 | Stop the line | | |
| TC-12 | Karigar jobs | | |
| TC-13 | Permissions | | |
| TC-14 | Audit trail | | |
| TC-15 | Live updates | | |
| TC-16 | Photos and files | | |
| TC-17 | Karigar view | | |
| TC-18 | Notifications and email | | |
## What was and was not verified
- **Verified against the running local system:** the seeded data (lead, parcel, piece, job, customer and stock-out codes and counts), the Today cards and showcase figures, the Leads tab counts, the piece search, the staff permission list, and the two `forbidden` answers in TC-13.
- **Taken from the code and docs, not run end to end:** the screen wording and button labels (read from the web components), the write flows in TC-04 to TC-12 and TC-16, the live-update and offline behaviour, and the expected next ids (`LD-2026-214`, `SO-109`). If a step differs on screen, the screen is right: tell me and I will correct this page.
- **Out of scope here:** WhatsApp with Meta, SES email intake, and the prototype-store screens listed at the top.
