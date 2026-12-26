# Staff manual test plan
A step-by-step manual test plan for the **staff** role, with the exact test data to type and the exact result to expect. It covers every staff screen and operation that is wired to the database. Setup first: [end-to-end-setup.md](end-to-end-setup.md).
How the expected results were obtained: every answer, sentence, code and number in this plan was produced by running the same operation through the api on a throwaway copy of the demo database (a separate lane, since dropped) on commit `44c2fb1`, as the seeded staff user Rajesh Verma and the seeded owner Sanjay Seth. Screen wording (button and field labels) was read from the web components. Where a screen may add its own wording before the server answers, the plan says so. Nothing in this plan was run on your own database.
## 1. Read this first
### Where the data you see comes from
| What you see | Source |
| --- | --- |
| Leads, Stock, Parcels, Karigar jobs, Customers, Today cards, Stock-out history | The database `goldsmith_dev`, filled once by `npm run db:seed`. The seed loads the web prototype's demo data for the shop "Jai Gulab Dev Jewellers". |
| The "late" leads and old parcels | The seed sets demo times relative to the moment it ran. Time has passed since, so the 8-hour lead limit is long over. |
| Convert a lead, the lead version of Order copy, Broadcast, Catalogue, Scrap request | Still the in-browser prototype store with the same demo data. They never read or write the database. Smoke-test only (UC-26). The standalone **Order copy to a karigar** page (open `/order-copy`, no lead) is wired to the database. |
A new database has no shop, and the setup wizard (EP-45) is not built, so you cannot test from an empty system. To go back to the baseline: `npm run db:reset && npm run db:seed`. That also deletes every user you created (including `prabhu`), and the seeded users have no password again, so run `npm run db:dev-password -- "<name>" "counter-2026"` for each one you need.
### Baseline: what the seeded database holds
| Area | Baseline |
| --- | --- |
| Leads | 11: LD-2026-201, 202 converted; 203, 204 lost; 207, 208, 209 need a glance; 210, 211, 212 being worked; 213 opened. (205 and 206 do not exist.) Tabs show Glance 3, Worked 4, All 11 |
| Pieces | 92: in stock 42, billed 23, draft 14, with the owner 13. Pure gold on the floor `1847.2000` g, sellable 42, held back 27 |
| Parcels | BATCH-2026-041 released; 043 open (3 of 12 tagged); 044 stopped, mismatch 138 mg short; 045 open (7 of 12 tagged); 046 open, fully tagged and checked, exact |
| Karigar jobs | MO-2026-112, 113, 116, 121 handed over; 115, 118, 119 on bench; 122 accepted; 125 sent. PR-101 stops MO-2026-118 |
| Customers | CU-001 to CU-008. CU-007 Sri Murugan Jewellers is not opted in; the other seven are |
| Stock-outs | SO-101 to SO-108 |
| Metal pool | `812.5800` g |
| Open edit proposals | ED-101 on TAG-9012, ED-102 on TAG-8841 |
| Files | FILE-2026-00001 to 00004 (the four demo photos) |
### Time-dependent numbers
The seed moves every demo date by how long ago it ran, so dates such as a lead's needed-by day, parcel arrival times and overdue-day counts depend on the day you seeded (your database: 28 Nov 2026). Read those from the screen; do not expect them to equal the examples. "Today" means the shop day in Asia/Kolkata. Your database was seeded earlier, so on your database "pieces out today" starts at 0 and "wishes due today" depends on the date you test. The baseline numbers above do not change with time. Lead ages ("arrived N h ago") grow every day.
### Test accounts
| Who | Phone to type | Role | Password |
| --- | --- | --- | --- |
| `prabhu` (your account) | `8637694168` | staff | the one you set from the activation link |
| Rajesh Verma | `98410 11111` | staff | `counter-2026` |
| Deepak Rao | `98410 22222` | staff | `counter-2026` |
| Sanjay Seth | `98410 33333` | owner | `counter-2026` |
| Vijay Kumar | `98400 40404` | karigar | `counter-2026` |
Run the staff tests as `prabhu` and keep a second browser (private window) signed in as Sanjay Seth for the owner steps. The password needs at least 8 characters. Five wrong passwords lock an account for 15 minutes, and sign-in is limited to 10 attempts per phone per 15 minutes.
### How to check results
Open a SQL prompt:
```sh
docker exec -it goldsmith-erp-postgres-1 psql -U postgres -d goldsmith_dev
```
Every use case ends with a **Check** (SQL) and many with an **audit** line. Every write also prints one JSON line in the api terminal with `operation`, `role` and `outcome` (`ok`, `refused`, `error`). A rule refusal is `refused`, not a failure of the test. Find the audit trail with:
```sql
select kind, actor_name, entity_type, entity_id, at from audit_entries order by at desc limit 10;
```
### Rules for this plan
- Run the use cases in order. Later ones use the results of earlier ones (the running totals in UC-11 to UC-16).
- "Expected" is what a correct build shows. If the screen differs from this plan, note it as a finding; do not change the data to fit.
- Replace `<date +14 days>` with a real date two weeks from today, written as the date picker needs it (the api format is `YYYY-MM-DD`).
- Photos for upload tests: the four JPEGs in `packages/web/src/assets/images/` (about 0.8 to 1.2 MB each).
## 2. Screen map for staff
After sign-in staff land on **Today**. The left menu for staff has **Work**: Today, Leads, Stock (Showroom stock), Stock-out (only for staff in the finance team; the seeded staff are in sales and finance), On approval, Estimates, Sets, Parcels, Karigar jobs, Customers; and **Outreach**: Broadcast, Catalogue. There is no Decisions, Metal pool, Karigars, Staff, Scales & rules, Shop settings or Security log. Screen addresses are `/<screen id>`: `/today`, `/leads`, `/stock`, `/stock-out`, `/parcels`, `/job-tracker`, `/customers`.
## 3. Named test data
Use these values exactly. Each has an id so the use cases can refer to it.
### Leads
| Id | Customer | Phone | Items | Needed by | Note |
| --- | --- | --- | --- | --- | --- |
| LEAD-OK | Meenakshi Subramanian | `+91 94440 22189` | 1) Polki choker, style Kundan, qty 2, about 45.5 g each. 2) Matching jhumka, qty 1, no weight | `<date +14 days>` | Likes green meena |
| LEAD-PHOTO | Photo Lead | none | Ring like the photo, qty 1, plus one photo | none | none |
| LEAD-BAD-1 | (empty) | | Ring, qty 1 | | |
| LEAD-BAD-2 | Mrs Test | | no items | | |
| LEAD-BAD-3 | Mrs Test | | one line with an empty name, qty 1 | | |
| LEAD-BAD-4 | Mrs Test | | Ring, qty 1 | 30 Feb 2027 | |
| LEAD-BAD-5 | Mrs Test | | Ring, qty 1, about `12.34567` g | | |
### Customers
| Id | Name | Phone | City | Address | Group | Birthday | Anniversary | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CUST-OK | Anita Desai | `98765 01234` | Chennai | 12 Usman Road, T Nagar | VIP Bridal | **today's day and month** | 14 Feb | Prefers antique finish |
| CUST-DUP | Anita Duplicate | `+91 98765-01234` | | | Regular | | | |
| CUST-BAD-1 | (empty) | `9876501234` | | | Regular | | | |
| CUST-BAD-2 | Short Phone | `98765` | | | Regular | | | |
| CUST-BAD-3 | Half Birthday | `9876509999` | | | Regular | day 12, no month | | |
| CUST-BAD-4 | Wrong Birthday | `9876508888` | | | Regular | 31 Feb | | |
### Pieces already in the database
| Tag | Name | State | Gross g | Stone g | HUID | Use |
| --- | --- | --- | --- | --- | --- | --- |
| TAG-7702 | Chettinad Temple Haram | in stock | 36.2000 | 5.0000 | TS4F5T | Sale S1, search |
| TAG-7703 | Kasu Mala | in stock | 27.7000 | 3.2000 | 37E3R3 | Edit E1, stop the line |
| TAG-7704 | Chettinad Temple Haram | in stock | 25.2000 | 2.4000 | E28JS9 | Edit E2 (HUID) |
| TAG-7705 | Antique Temple Jhumka | in stock | 23.0000 | 2.0000 | 7KB6CP | Sale S1 |
| TAG-7706 | Temple Nakshi Ring | in stock | 20.1000 | 1.6000 | 643DXT | Sale S2 (with an open edit) |
| TAG-8841 | Antique Kundan Choker | in stock, open edit ED-102 | 48.6500 | 7.0600 | 9X82K1 | "An edit is already waiting" |
| TAG-9404 | Antique Temple Jhumka | draft | 19.6000 | 4.2500 | 404HX7 | "Not in stock" |
| TAG-8320 | Floral Polki Kada | billed | 31.0844 | 5.5631 | 629DUG | "Already taken" |
### Edits
| Id | Piece | Field | New value | Reason |
| --- | --- | --- | --- | --- |
| E1 | TAG-7703 | gross weight | `27.65` | Re-weighed on the 0.0001 g scale |
| E2 | TAG-7704 | HUID | `e28js0` (lower case on purpose) | Hallmark slip shows E28JS0 |
| E3 | TAG-7706 | stone count | `4` | Counted four stones under the loupe |
### Sales
| Id | Tags | Seller | Reference | Tax invoice |
| --- | --- | --- | --- | --- |
| S1 | TAG-7702, TAG-7705 | Rajesh Verma | `REF-2026-1182` | `INV-2026-0855` |
| S2 | TAG-7706 | any | `REF-TEST-2` | `INV-TEST-2` |
### Parcels
| Id | Karigar | Order reference | Weighing (Bench balance) | What is inside |
| --- | --- | --- | --- | --- |
| PARCEL-A | Vijay Kumar | `PO-TEST-1` | gross `120.5`, stones `8.25` (net 112.25) | Temple Haram x 1, Kasu Mala x 1 |
| PARCEL-B | Vijay Kumar | none | gross `100`, stones `5` | Temple Haram x 1 |
| Piece | Parcel | Kind | Name | HUID | Purity | Style | Collection | Stones | Gross g | Stone g |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A1 | A | Temple Haram | Temple Haram Test | `AB12CD` | 22K | Temple | Temple Edit | 3 | `75.25` | `5.2` |
| A2 | A | Kasu Mala | Kasu Mala Test | `CD34EF` | 22K | Temple | Temple Edit | 2 | `45.25` | `3.05` |
| B1 | B | Temple Haram | Mismatch Test | `MM11MM` | 22K | | | 1 | `99.99` | `5` |
A1 and A2 add up exactly: gross 120.5000, stones 8.2500. B1 is 10 mg short of the parcel.
### Order copy and job (api only, see UC-18)
Title `Test Temple Haram pair`, brief `Chettinad finish, two pieces`, quantity 2, purity 22K, style Chettinad, category Temple Haram, target gross `80`, target net `72`, tolerance `0.5`, karigar Lakshmi Devi (KG-01), due `<date +14 days>`, gold issued `66.5`.
### Files
| Id | File | Expected |
| --- | --- | --- |
| FILE-OK | any JPEG from `packages/web/src/assets/images/` | stored |
| FILE-TXT | a `.txt` file | refused |
| FILE-PDF | a PDF | refused as a photo, accepted as a PO |
| FILE-BIG | `head -c 11000000 /dev/zero > /tmp/big.jpg` (11 MB) | refused |
## 4. Use cases
Each case has: goal, data, steps, expected result (screen and api sentence), the check, and negative tests. "Refused" lines quote the server's sentence, which the screen shows.
### UC-01 Sign in, stay signed in, sign out
Data: `prabhu` / `8637694168`.
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open `http://localhost:3000` signed out | The sign-in page |
| 2 | Phone `8637694168`, a wrong password | "Phone number or password is wrong." No hint which one |
| 3 | A phone that does not exist (`9000000000`) with any password | The same sentence |
| 4 | The right password | Landing screen **Today**; the menu is the staff menu in section 2 |
| 5 | Reload the page | Still signed in, still on the same screen |
| 6 | Open `/security`, `/shop-settings`, `/staff-directory`, `/metal-pool` by address | Each opens Today with the notice "You do not have access to <screen>. Showing Today." and the address returns to `/` |
| 7 | Sign out, then press the browser Back button | The sign-in page; no staff data |
Negative: do not exceed a few wrong attempts. After 5 wrong passwords in a row the account answers "Too many wrong passwords. Try again after HH:MM." (shop time) for 15 minutes.
Check: `select name, role, status from users where phone = '+918637694168';` gives `prabhu | staff | active`. Audit kind `signed_in` for each success.
### UC-02 Today home
Data: baseline.
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open Today | Cards in this order: (1) three red lead cards LD-2026-207 ("Unknown sender's lead is past the 8 h limit", button "Check it"), LD-2026-208 (Ramesh Sharma, "Check it"), LD-2026-213 (Mrs Lakshmi Narayanan, "Work it"); (2) "1 more lead is close to or past the limit" ("See leads"); (3) BATCH-2026-044 "Parcel from Mahesh Soni is 138 mg short" ("Open parcel"); (4) "Vijay Kumar stopped job MO-2026-118" (no button); (5) "9 pieces still untagged in BATCH-2026-043" and "5 pieces still untagged in BATCH-2026-045" ("Tag pieces"); (6) "BATCH-2026-046 is fully tagged and ready to match" ("Match and release") |
| 2 | Read the showcase figures | Pure gold on the floor `1847.2000` g, sellable 42, held back 27, pieces out today 0, gold out today `0.0000` g |
| 3 | Search `TAG-7702` | Chettinad Temple Haram, in stock, gross `36.2000` g, stone `5.0000` g, pure gold `31.2000` g |
| 4 | Search `7702` | No piece (search is exact tag, exact HUID, or name contains) |
| 5 | Search `ts4f5t` | The same piece (HUID, any case) |
| 6 | Search `haram` | One piece: the first whose name contains it, `TAG-7701` Temple Nakshi Haram (with the owner). This search shows a single piece, not a list |
| 7 | Click "Check it" on LD-2026-207 | The lead review screen for that lead |
| 8 | Click "Open parcel" on BATCH-2026-044 | The match screen for that parcel |
Check: `select status, count(*) from pieces group by 1;` gives billed 23, draft 14, in_stock 42, with_owner 13. Sellable is `in_stock`; held back is draft plus with_owner (27).
### UC-03 Leads: browse, tabs, detail
Data: baseline.
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open Leads | Three lists with counts: Needs a glance 3, Being worked 4, All 11. Newest first by default; a Sort choice puts the longest-waiting first |
| 2 | Needs a glance | LD-2026-207 "A photo we could not read · +91 90037 44120", LD-2026-208 "Sharma wedding · 2 harams, 1 choker · read automatically", LD-2026-209 "Bulk chain order · Erode wholesaler · 40 pieces". Each says "8 h limit passed · owner told" |
| 3 | Being worked | LD-2026-210 (Mrs Nair, counter), 211 (Kavitha Jewellers, email), 212 (Dr Fathima Beevi, WhatsApp) being worked; LD-2026-213 (Mrs Lakshmi Narayanan, counter) opened |
| 4 | All | Also LD-2026-201 and 202 converted, 203 and 204 lost |
| 5 | Open LD-2026-208 | Customer Ramesh Sharma, phone `+91 98401 55504`, a needed-by date (the seed shifts it with the day you seeded: `2026-12-16` on a database seeded on 28 Nov), items 2 x Temple Haram (Chettinad, 80.0000 g) and 1 x Kundan Choker (41.5900 g), the original WhatsApp message, and the fields the system read with a "Sure" or "Please check" mark. "Weight of each haram: around 80 g" and the needed-by line are flagged "check this" |
Check: `select code, source, state from leads order by code;`.
### UC-04 Add a lead by hand
Data: LEAD-OK, LEAD-BAD-1 to 5.
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Leads, then add a lead. Submit LEAD-BAD-1 (no name) | "Add the customer name." Nothing saved |
| 2 | LEAD-BAD-2 (no items) | "Add at least one item." |
| 3 | LEAD-BAD-3 (empty item name) | "Say what each line is." |
| 4 | LEAD-BAD-4 (30 Feb 2027) | "That date is not a real date. Check the day, month and year." (the date picker may block it first) |
| 5 | A line with quantity 0 | The field is refused (quantity must be at least 1) |
| 6 | LEAD-BAD-5 (`12.34567` g) | "Enter grams with up to four decimals, e.g. 12.3456" |
| 7 | Submit LEAD-OK | A new lead; code is the next number after the highest (`LD-2026-214` on the baseline) |
| 8 | Open it | Source `counter`, state **opened**, taker your name, "within time · 8 h left", customer Meenakshi Subramanian, phone `+91 94440 22189`, items "Polki choker x 2 (Kundan, 45.5000 g)" and "Matching jhumka x 1", note "Likes green meena". Title reads "Meenakshi Subramanian · 2 x Polki choker, 1 x Matching jhumka" |
| 9 | Double-click Submit quickly (or resend the same request) | Only one lead is created: a repeat with the same Idempotency-Key returns the same code |
| 10 | In the owner's browser open Leads | The new lead is there without a reload |
Api-only: the same key with different content is refused with "This Idempotency-Key was already used for a different request. Send it again with a new key."
Check:
```sql
select l.code, l.source, l.state, u.name as taken_by from leads l left join users u on u.id = l.taken_by order by l.code desc limit 2;
select kind, actor_name, entity_id from audit_entries order by at desc limit 1;   -- lead_created, your name
```
### UC-05 Check and keep a lead the system read (needs a glance)
Data: LD-2026-208 (read automatically, version at least 2).
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open LD-2026-208 from Today ("Check it") | "Check a lead" screen: Customer, Phone, Needed by, Wants, and "What the system pulled out · fix anything wrong" |
| 2 | Clear the customer name and press Check and keep | "Add the customer name." |
| 3 | Remove all items | "Add at least one item the customer wants." |
| 4 | Type an impossible needed-by date | "The needed-by date is not a valid date." |
| 5 | Fix everything (name Ramesh Sharma, phone `+91 98401 55504`, keep the needed-by date shown, items as read) and press Check and keep | State becomes **opened**, "read cleanly"; Glance count drops from 3 to 2 |
| 6 | Open the same lead again and try to keep it again | "This lead has already been opened." and a note that changes are not saved |
| 7 | With two browsers on the same lead, keep in one, then keep in the other from the old screen | The second is refused: "Someone else changed this lead. Reload and try again." |
Check: `select code, state, confidence, version from leads where code = 'LD-2026-208';` and audit kind `lead_confirmed`.
### UC-06 Work a lead, mark it lost, "Not an order"
Data: LD-2026-213 (opened), LD-2026-207 (glance), LD-2026-209 (glance), LD-2026-201 (converted), the new lead from UC-04.
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open LD-2026-213 and press the work button ("Work it") | State **being worked**; the SLA clock stops; the Today card for it disappears. The first person who took it keeps the credit (Deepak Rao stays as taker) |
| 2 | Try to work LD-2026-207 without checking it | "Check and keep this lead first." |
| 3 | Mark LD-2026-209 lost with an empty reason | "Say why the lead was lost." |
| 4 | Mark it lost with reason `Price too high` | State **lost**; it leaves the Glance list; shows under All with "Why it was lost: Price too high" |
| 5 | Mark LD-2026-201 (converted) lost, reason `x` | "A converted lead cannot be marked lost." |
| 6 | Mark LD-2026-207 "Not an order" | Accepted; the lead leaves the Glance list |
| 7 | Mark a lead that does not exist lost (api) | "Lead LD-2026-999 was not found." |
Check: `select code, state, lost_reason from leads where code in ('LD-2026-209','LD-2026-207','LD-2026-213');` Audit kinds `lead_work_started`, `lead_lost`, `lead_not_an_order`.
### UC-07 Photos on a lead
Data: LEAD-PHOTO, FILE-OK.
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Add a lead, "Attach a photo (optional)", pick FILE-OK, submit LEAD-PHOTO | The lead is created with one photo; its detail shows the photo |
| 2 | (Api) create another lead with a file that is already attached elsewhere | "Attach only a photo you uploaded for this lead." |
Check: `select code, content_type, size_bytes from stored_files order by code desc limit 2;` and audit kind `file_attached`.
### UC-08 Customers: list, search, add, validation
Data: CUST-OK, CUST-DUP, CUST-BAD-1 to 4.
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open Customers | 8 customers, for example CU-001 Meera Iyer, CU-002 Priya Malhotra, CU-003 Arjun & Kavya, CU-004 Ramesh Sharma, CU-005 Mrs Nair, CU-006 Deepa Krishnan, CU-007 Sri Murugan Jewellers, CU-008 Dr Fathima Beevi. Phones are shown as `+91 98401 55501` and so on |
| 2 | Search `anita` | "Nobody matches that. Clear the search or add them as a new customer." |
| 3 | Filter group **Wholesale** | Only Sri Murugan Jewellers (Not opted in) |
| 4 | Add a customer: CUST-BAD-1 | "Add the customer name." |
| 5 | CUST-BAD-2 | "Add a phone number with at least 10 digits. It is also the WhatsApp number." |
| 6 | CUST-BAD-3 | "Give both the day and the month of the birthday, or neither." |
| 7 | CUST-BAD-4 | "That birthday is not a real date. Check the day and the month." |
| 8 | CUST-OK, consent source "At the counter" | Saved as `CU-009` (next number); opted in; Chennai |
| 9 | Search `anita`, search `01234`, search `Chennai` | CU-009 is found each time |
| 10 | Add CUST-DUP | "A customer with this phone number already exists." with a link to the existing record. The phone is matched on digits, so `+91 98765-01234` equals `98765 01234` |
| 11 | Look a customer up by phone `098765 01234` on the add form | "This number is already a customer" |
Check:
```sql
select code, name, phone, city, customer_group, opted_in, dob from customers where code = 'CU-009';
-- phone is stored as +919876501234
select kind, source, channel from consent_events where customer_id = (select id from customers where code='CU-009');
-- opt_in | counter | whatsapp
```
Audit kind `customer_added`.
### UC-09 Edit a customer, consent, deletion request
Data: CU-009.
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open CU-009, "Edit details", change City to `Coimbatore`, save | The drawer shows Coimbatore |
| 2 | Edit CU-009 in one browser and save in another from the old screen | "Someone else changed this customer. Reload and try again." |
| 3 | Change the phone to `9840155501` (CU-001's number) | "A customer with this phone number already exists." |
| 4 | "Record opt-out", source "At the counter" | Not opted in; a new ledger line |
| 5 | Record opt-out again | Nothing new is recorded (no second line) |
| 6 | "Record consent", source "On a form" | Opted in; a new line |
| 7 | Read the consent history | Newest first: `opt_in` form, `opt_out` counter, `opt_in` counter, each with your name and the channel `whatsapp` |
| 8 | Ask for the customer to be erased (deletion request): reference and reason, received at the counter | A request code `DR-001`; staff cannot erase (only the owner decides) |
| 9 | Ask again for the same customer | "A deletion request is already open for this customer." |
| 10 | (Api) staff calls `eraseCustomer` | "Only the owner can erase a customer." |
Check: `select kind, source from consent_events where customer_id = (select id from customers where code='CU-009') order by seq desc;` Audit kinds `customer_edited`, `customer_opted_out`, `customer_consent_recorded`, `deletion_request_recorded`.
### UC-10 Showroom stock: browse, filter, search, piece drawer
Data: baseline pieces.
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open Stock | Totals: 42 in stock, pure gold `1847.2000` g |
| 2 | Lists: **Can sell** 42, **With QC** 27, **Billed** 23 | Each count matches the totals above. |
| 3 | Search `TAG-7702` | One piece |
| 4 | Search `TS4F5T` (HUID) | The same piece |
| 5 | Search `haram` | Five pieces (TAG-8728, 8743, 8707, 7704, 7702) |
| 6 | Search `TAG-0000` | No piece |
| 7 | Open TAG-7702 | Drawer: name Chettinad Temple Haram, purity 22K, style Chettinad, collection Festive Bridal 2026, HUID TS4F5T, gross `36.2000` g, stones `5.0000` g (3 stones), pure gold `31.2000` g, days in stock, who made it, parcel, photos, edit history ("No edits. The weights are as tagged."), state moves |
| 8 | Open TAG-8841 | Shows the open edit "Gross 48.6500 → 48.6100 g" and "An edit is already waiting for the owner" |
Check: `select tag_no, name, status, gross_units, stone_units from pieces where tag_no = 'TAG-7702';` gives `TAG-7702 | Chettinad Temple Haram | in_stock | 362000 | 50000` (weights are stored in units of 0.0001 g).
### UC-11 Propose a change to a tag (staff), owner decides
Data: E1, E2, E3. Do E3 only in UC-12.
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Stock, open TAG-7703, press **Edit tag** | "Propose a change to a tag": "What should change?", From, To, "Why? The owner will read this." "This goes to the owner. The piece stays sellable while he decides." You cannot change the weight yourself |
| 2 | Gross weight, To `27.65`, reason `ab` | "Say why. The owner will read this." |
| 3 | To `27.7` (the current value), reason ok | "That is already the gross weight." |
| 4 | To `27.65432` | "Type the new weight in grams, up to four decimals." |
| 5 | Stone weight, To `30` | "Stones cannot weigh more than the piece." |
| 6 | Stone count, To `2.5` | "Stone count must be a whole number." |
| 7 | HUID, To `AB12` | "A HUID is 6 letters and digits, like 9X82K1." |
| 8 | Open TAG-9404 (draft) and propose a name change | "TAG-9404 is not in stock, so it cannot be edited." |
| 9 | Open TAG-8841 and propose a name change | "An edit is already waiting for the owner on TAG-8841." |
| 10 | Submit E1 on TAG-7703 | "Sent to the owner"; a code `ED-103` (next number after ED-102); the piece shows the open proposal |
| 11 | Propose a second edit on TAG-7703 | "An edit is already waiting for the owner on TAG-7703." |
| 12 | Submit E2 on TAG-7704 | `ED-104` |
| 13 | As staff, look for a way to approve or refuse | None. Only the owner can: (api) "Only the owner can approve a tag edit.", "Only the owner can apply an edit.", "Only the owner can refuse an edit." The waiting-edits list is owner-only: "Only the owner can see the edits waiting for him." |
Owner side (second browser, Sanjay Seth):
| Step | Action | Expected |
| --- | --- | --- |
| 14 | Open the waiting edits | ED-101 (TAG-9012 stone count 4 → 5), ED-102, ED-103, ED-104 |
| 15 | Agree to ED-103 | "Editing a tag needs the owner's WhatsApp code." The code is sent by WhatsApp; **locally the stub sends nothing**: the api log only prints `[edit-token stub] code for ED-103 to +91 ••••• 33333`. You cannot read the code |
| 16 | To finish the test locally: Shop settings, switch **Require the edit token** off. Then apply ED-103 | Applied |
| 17 | Refuse ED-104 (a reason is optional) | Refused |
Expected after step 16 and 17:
- TAG-7703 gross `27.6500` g; the edit history shows from `27.7000` to `27.6500`, change `-0.0500` g, net `24.5000` → `24.4500` g, proposed by `prabhu` (your name), decided by Sanjay Seth.
- TAG-7704 HUID stays `E28JS9`; the edit shows refused.
- Pure gold on the floor falls by `0.0500` g (`1847.2000` → `1847.1500`).
Check:
```sql
select p.tag_no, e.code, e.field, e.status from piece_edits e join pieces p on p.id = e.piece_id order by e.proposed_at desc limit 3;
select kind, actor_name from audit_entries where kind like 'edit_%' order by at desc limit 5;
```
Audit kinds `edit_proposed`, `edit_token_sent`, `edit_applied`, `edit_refused`. When the E2 value is accepted by an owner it is stored upper case (`E28JS0`).
### UC-12 Stock-out (a sale)
Data: S1, S2, E3. Run after UC-11. Run it as a staff member in the finance team (the seeded staff are). Staff outside the finance team have no Stock-out in the menu and see "Only the finance team or the owner can take pieces out of stock." at `/stock-out`. The estimate sale ("From an approved estimate") is described in [estimates.md](estimates.md).
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open Stock-out and press record with no tags | "Add the pieces that are leaving." |
| 2 | Add `TAG-0000` | "No piece with that tag." |
| 3 | Add `TAG-9404` (draft) | "TAG-9404 is not in stock." |
| 4 | Add `TAG-8320` (billed) | "TAG-8320 is already taken. It was billed a moment ago." (the screen may say "was sold by <name> just now") |
| 5 | Add `TAG-7702` and `tag-7705` (lower case is fine) | Both listed under "Leaving the floor" with pure gold `31.2000` and `21.0000`, total `52.2000` g |
| 6 | Leave reference empty and submit | "Enter the reference number." |
| 7 | Reference `REF-2026-1182`, invoice empty | "Enter the tax invoice number from your billing book." |
| 8 | "Who sold it": pick Vijay Kumar (a karigar), if the list allows it | The list only offers active staff and owner. (Api: a karigar is refused: "Pick an active staff member as the seller.") |
| 9 | Seller Rajesh Verma, reference `REF-2026-1182`, invoice `INV-2026-0855`, submit | A new record, `SO-109` on the baseline; "This locks the pieces for good" |
| 10 | Add `TAG-7702` again | "TAG-7702 is already taken. It was billed a moment ago." |
| 11 | Open Today | Sellable 40, held back 27, pure gold on the floor `1794.9500` g, pieces out today 2, gold out today `52.2000` g |
| 12 | Open the stock-out record SO-109 | Seller Rajesh Verma, recorded by you, reference, invoice, 2 pieces, pure gold `52.2000` g, each piece with tag, name, purity, HUID, pure gold |
| 13 | Propose edit E3 on TAG-7706 (stone count 4), then sell TAG-7706 as S2 | Sale `SO-110`. The open proposal becomes **void** with reason "sold"; the piece no longer shows an open proposal |
| 14 | (Api) send an `amountINR` with the sale | Refused as invalid (`Unrecognized key`): pricing is off, no amount is stored |
Running totals after UC-12: sellable 39, pieces out today 3 (TAG-7702, 7705, 7706).
Check:
```sql
select s.code, s.billing_ref, s.invoice_no, count(p.*) as pieces from stock_outs s join stock_out_pieces p on p.stock_out_id = s.id group by 1,2,3 order by s.code desc limit 2;
select tag_no, status from pieces where tag_no in ('TAG-7702','TAG-7705','TAG-7706');   -- all billed
select p.tag_no, e.status, e.void_reason from piece_edits e join pieces p on p.id = e.piece_id where p.tag_no = 'TAG-7706';  -- void | sold
```
Audit kinds `stock_out`, one `piece_state_changed` per piece, `edit_voided`. A sale cannot be undone from the app.
### UC-13 Parcels: list and arrival (two ways)
Data: PARCEL-A, PARCEL-B.
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open Parcels | Baseline open and stopped parcels: BATCH-2026-046 (4 of 4 tagged, 4 checked), 045 (7 of 12), 043 (3 of 12), 044 (stopped, 12 of 12). 041 is released and not listed |
| 2 | Arrival, with **no** karigar chosen | "Say which karigar it came from." |
| 3 | Karigar Vijay Kumar, weighing with no gross | "Enter what the parcel weighs on the scale." (or "Weigh the parcel first.") |
| 4 | Gross `10`, stones `50` | "Stones cannot weigh more than the whole parcel." |
| 5 | Gross `100.12345` | "Enter grams with up to four decimals, e.g. 12.3456" |
| 6 | Pick no scale | "Pick the scale this was weighed on." |
| 7 | Empty contents list | "List what is inside the parcel." |
| 8 | Contents count `0` | The count must be at least 1 |
| 9 | Enter PARCEL-A (order reference `PO-TEST-1`, Bench balance, gross `120.5`, stones `8.25`; Temple Haram 1, Kasu Mala 1) and open it for tagging | A new parcel, next number after the highest (`BATCH-2026-047`), stage 2, status open. Pure gold line shows net `112.2500` g |
| 10 | Add a second tray (gross `10`, stones `1`) before tagging | Allowed: two trays, totals add up; on a one-tray parcel "Remove this tray" is not possible ("A parcel keeps at least one weighing.") |
| 11 | From Karigar jobs, hand a **ready** job over (UC-18), then open the new parcel and weigh it | The parcel from the job (stage 1) is weighed once; weighing it a second time says "This parcel has already been weighed." |
| 12 | Weigh a parcel that already has tags and add a tray | "Tagging has started. Weighings can no longer change." |
Note on capacity: a weighing above the scale's capacity (Bench balance holds `600.0000` g) is **not** refused by the server; the screen shows a capacity warning (see [scales.md](scales.md)).
Check: `select code, stage, status, verdict from parcels order by code desc limit 2;` Audit kinds `parcel_created_without_job`, `parcel_arrival_recorded`, `parcel_weighing_added`.
### UC-14 Tag the pieces
Data: PARCEL-A pieces A1 and A2.
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open PARCEL-A for tagging | "Tag the first item"; the screen offers a new tag number (format `TAG-MMYY-NNNN`, for example `TAG-1226-9405`) |
| 2 | A1 with the name empty | "Name the piece." |
| 3 | A1 with stones heavier than the piece (gross `5`, stones `75.25`) | "Stones cannot weigh more than the piece." |
| 4 | A1 with HUID `AB12` | "A HUID is 6 letters and digits, like 9X82K1." |
| 5 | Save A1 as in the table | Saved as a draft piece; progress "1 of 2 tagged"; pure gold of the piece shows `70.0500` g (gross minus stones) |
| 6 | Tag A2 with the same tag number as A1 | "TAG-1226-9405 is already used on another piece." |
| 7 | Tag A2 with HUID `AB12CD` | "AB12CD is already on TAG-1226-9405." |
| 8 | Save A2 | "2 of 2 tagged"; "Every item on the list is tagged." |
| 9 | Try to tag a third piece | "All 1 Temple Haram on the list are already tagged." (the list counts decide how many tags are allowed) |
| 10 | On a parcel with two or more trays, tag without choosing a tray | "Pick a tray this parcel was weighed in." |
The verdict now reads **exact**: the tags add up to gross `120.5000` g and stones `8.2500` g, every gap `0.0000`.
Check: `select tag_no, status, gross_units, stone_units, huid from pieces where huid in ('AB12CD','CD34EF');` gives gross `752500`/`452500`, stone `52000`/`30500`, status `draft`. Audit kind `tag_saved`.
### UC-15 Check each piece, send back, re-tag
Data: A1, A2.
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open A1 ("Check this piece"). Tick only two of the three checks | "Confirm all three checks first." |
| 2 | Tick all three, re-weigh `75.2400` (tag says `75.2500`) | "Differs by 10 mg. Send the tag back to be weighed again." |
| 3 | Re-weigh `75.25`, all three ticked | "This piece is checked." |
| 4 | Do it again | Accepted, nothing new is written |
| 5 | On A2 press send back, reason `Photo missing` | A2 shows "sent back" with your name, the reason and the time |
| 6 | Check A2 now | "This piece was sent back. Re-tag it before checking." |
| 7 | Re-tag A2 with the same values (edit the tag, save) | The send-back clears |
| 8 | Check A2 with re-weigh `45.25`, all three ticked | Checked. Progress "2 of 2 tagged, 2 checked" |
| 9 | Try to release before all pieces are checked (use PARCEL-A before step 8) | "Check every piece before releasing the parcel." |
Check: `select tag_no, status from pieces where huid in ('AB12CD','CD34EF');` stays `draft` until release. Audit kinds `qc_checked`, `tag_sent_back`, `tag_saved`.
### UC-16 Match and release; a parcel that does not add up
Data: PARCEL-A (exact), PARCEL-B (mismatch), BATCH-2026-046, BATCH-2026-044.
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open PARCEL-A on the match screen | "This parcel": the parcel said gross `120.5000` g, stones `8.2500` g, net `112.2500` g; tags say the same; gaps all `0.0000`; verdict **exact**; "Checks before release" all done; the release button is enabled |
| 2 | Release | PARCEL-A leaves the Parcels list. A1 and A2 become **in stock**. Sellable rises by 2 (after UC-12: 39 → 41) and pure gold on the floor to `1888.7000` g (that exact figure holds only in this order) |
| 3 | Release it again (api) | "This parcel has already been released." |
| 4 | Release BATCH-2026-046 (exact, fully checked) | Released; its 4 pieces become in stock; Today loses the "ready to match" card |
| 5 | Enter PARCEL-B (gross `100`, stones `5`; Temple Haram x 1) and tag B1 (gross `99.99`) | Verdict **mismatch**, gap gross `-0.0100` g, "10 mg short". The parcel is **stopped** at once |
| 6 | Open Today | A stop card "Parcel from Vijay Kumar is 10 mg short" |
| 7 | As staff try to release PARCEL-B | "The weights do not agree. Only the owner can clear this." |
| 8 | Open BATCH-2026-044 and try to tag or re-tag a piece | "This parcel is stopped. Only the owner can start it again." |
| 9 | Owner browser: the owner has a notice for the mismatch and clears it from the owner screen | Staff cannot clear |
Check:
```sql
select code, stage, status, verdict from parcels order by code desc limit 3;
select tag_no, status from pieces where huid in ('AB12CD','CD34EF','MM11MM');  -- A1, A2 in_stock after release; B1 draft
```
Audit kinds `piece_state_changed` (draft to in_stock), `parcel_stopped` for PARCEL-B. See [match-gate.md](match-gate.md) for the three owner clearances.
### UC-17 Stop the line (problems)
Data: TAG-7703 (in stock), BATCH-2026-043, MO-2026-122.
| Step | Action | Expected |
| --- | --- | --- |
| 1 | On a piece, parcel or job press **Stop the line** and send with an empty text | "Say what is wrong." |
| 2 | Text `ab` (two characters) | "Say what is wrong." (at least 3 characters) |
| 3 | TAG-7703, text `Clasp is loose, do not sell`, "Tell the owner" | A problem code (next after PR-101; `PR-102`); the piece is **stopped** |
| 4 | Try to sell TAG-7703 | "This piece is stopped. Only the owner can start it again." |
| 5 | Try to propose an edit on TAG-7703 | The same sentence |
| 6 | Stop the line on BATCH-2026-043: `Tray 2 is missing a haram` | The parcel is stopped; Today shows a card |
| 7 | Stop the line on MO-2026-122: `Karigar says stones not delivered` | The job is stopped ("Stopped. Only the owner can start it again.") |
| 8 | Stop a billed piece (TAG-8320), text `Customer says it is damaged` | "A closed piece cannot be stopped." |
| 9 | Stop `TAG-0000` | "Piece TAG-0000 was not found." |
| 10 | As staff clear a problem (api) | "Only the owner can clear a problem." |
| 11 | Owner clears the TAG-7703 problem | The piece returns to **in stock** |
Check: `select code, status, target_kind from problems order by raised_at desc limit 3;` Audit kinds `problem_raised`, `problem_cleared`. Clean up: ask the owner to clear every problem you raised, so later tests start clean.
### UC-18 Karigar jobs (tracker and the job flow)
The job can be created on the wired page `/order-copy` (fields: What it is, How many, Category, Style, Purity, "The brief, in your words and theirs", Finished piece should weigh, Gold inside it after stones, Allowed to be off by, Who makes it, Due date, gold handed over; button "Send the order copy"); the api route gives the same result. Opened from a lead it is still the prototype builder. Staff may also accept, start and mark ready on a karigar's behalf.
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open Karigar jobs | Lanes: **Sent** MO-2026-125; **Accepted** MO-2026-122; **On the bench** MO-2026-115, 118, 119; **Ready** none. Overdue: MO-2026-115, MO-2026-119 and MO-2026-118, worst first (the day counts grow every day: 10, 8 and fewer on 5 Dec on a database seeded on 28 Nov). MO-2026-118 shows "Stopped. Only the owner can start it again." |
| 2 | Filter "Show one karigar": Mahesh Soni, then "Show every karigar" | Only his jobs, then all |
| 3 | Create the order copy and job with the Order data from section 3 (on `/order-copy`, or through the api). The screen takes finished weight and gold inside **for each piece** and suggests the gold to hand over | `MO-2026-126`, status **sent**, allowance 70 (0.7% from Lakshmi Devi), gold issued `66.5000` g. The metal pool balance falls `812.5800` → `746.0800` g |
| 4 | Refused variants (api): karigar empty / quantity 0 / gold issued `-1` / net `90` with gross `80` | "Pick who makes it." / "How many pieces? Enter a whole number." / "Gold issued cannot be negative." / "The gold inside cannot be more than the whole piece." |
| 5 | Start MO-2026-126 before it is accepted | "Accept the job first." |
| 6 | Accept with the date in the past (`2020-01-01`) | "Pick a date from today on." |
| 7 | Accept with `<date +16 days>` | Status **accepted** |
| 8 | Start, note `Casting done` | **On the bench** |
| 9 | Mark ready | **Ready** (a "Handed over" button appears on its card) |
| 10 | "Handed over" | A parcel is created at stage 1 (`BATCH-2026-049` in the test run), job status **handed over**; the job leaves the tracker |
| 11 | Hand it over again | "Mark the job ready before handing it over." |
| 12 | Create a second job (gold issued `10`), then cancel it while **sent**, reason `ab` | The reason must be at least 3 characters |
| 13 | Cancel with reason `Customer cancelled the order` | Cancelled; the gold returns to the pool, which is back to the value it had before this second job was created |
| 14 | Accept a job, then try to cancel it | "A job the karigar has accepted cannot be cancelled." |
| 15 | Try any of this on MO-2026-122 or MO-2026-118 | "This job is stopped. Only the owner can start it again." |
Check: `select code, status from karigar_jobs where code = 'MO-2026-126';` and `select balance_units from metal_pools;` (`7460800` after step 3). Audit kinds `order_copy_job_created`, `job_accepted`, `job_started`, `job_marked_ready`, `job_handed_over`, `job_cancelled`.
### UC-19 Wishes (birthdays and anniversaries)
Data: CU-009 (birthday today).
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open the wishes queue (Today "wishes due today", or the wishes screen) | CU-009 Anita Desai, birthday, "VIP Bridal", "opted in · auto-send is off", action "Send now". Customers with a birthday or anniversary today in the seed also appear |
| 2 | Open the preview | "Happy birthday Anita! Warm wishes from all of us at Jai Gulab Dev. Do visit — we would love to show you something special." The message is not approved yet |
| 3 | Press Send now | **Refused**: "The WhatsApp template wish_birthday is not approved yet, so this message was not sent." (No Meta account exists locally, so this is the expected local result) |
| 4 | Send a wish to a customer with no birthday today (api) | "<name> has no birthday today, so no wish was sent." |
| 5 | Staff change the sender or the message | Not allowed: "Only the owner can change the shop rules." |
Check: `select code, status from wishes order by queued_at desc limit 3;` (no new row for CU-009). A real send needs WhatsApp mode and approved templates ([whatsapp.md](whatsapp.md)).
### UC-20 Notifications
| Step | Action | Expected |
| --- | --- | --- |
| 1 | After UC-18, open the notification list (bell) | App notices such as "Job MO-2026-126 (Test Temple Haram pair) is now handed over", "... is now sent", "... is now accepted" |
| 2 | Mark one read | It leaves the unread count |
| 3 | WhatsApp and email notices | Not delivered locally: the api log shows `[whatsapp stub] ...` lines only |
### UC-21 Files and photos
Data: FILE-OK, FILE-TXT, FILE-PDF, FILE-BIG.
| Step | Action | Expected |
| --- | --- | --- |
| 1 | In tagging (A1 or A2) add a photo FILE-OK | Uploaded; thumbnail shown on the tag and on the check screen |
| 2 | Upload FILE-TXT | "Only JPEG, PNG and WebP images can be uploaded." |
| 3 | Upload FILE-PDF as a photo | The same sentence |
| 4 | Upload FILE-BIG | "The file is larger than 10 MB, the largest allowed." |
| 5 | Open an uploaded photo | A signed link `/api/files/FILE-.../thumbnail?exp=...&sig=...` valid for 15 minutes; an edited or expired link answers not found |
| 6 | Upload FILE-PDF as a PO document (api, `purpose=po`) | Accepted |
Check: `select code, original_name, content_type, size_bytes from stored_files order by code desc limit 3;` Audit kind `file_attached`. Needs `npm run storage:up`.
### UC-22 Scale and weight helpers
| Step | Action | Expected |
| --- | --- | --- |
| 1 | In arrival or tagging pick **Platform scale** | The screen remembers it ("last scale") for your next piece |
| 2 | In tagging check a HUID that is already used (`TS4F5T`) | "TS4F5T is already on TAG-7702." |
| 3 | A new HUID such as `ZZ99ZZ` | Accepted |
| 4 | Parcel with 2 bench weighings and 1 platform weighing | The "last-digit" band reads `0.0051` g (2 x 0.00005 + 0.005) as the most the scales could explain |
### UC-23 What staff must not be able to do
Run these in a terminal after signing in as Rajesh (the phone and password above):
```sh
curl -s -c /tmp/jar -X POST localhost:4000/api/auth/signIn -H 'content-type: application/json' \
  -d '{"phone":"98410 11111","password":"counter-2026"}'
call() { curl -s -b /tmp/jar -X POST localhost:4000/api/ops/$1 -H 'content-type: application/json' -d "$2"; echo; }
```
| Call | Expected |
| --- | --- |
| `call listAuditEntries '{"pageSize":2}'` | `Only the owner can read the security log.` |
| `call listUsers '{}'` | `Only the owner can add staff or change a role.` |
| `call setSetting '{"key":"requireEditToken","value":false,"version":1}'` | `Only the owner can change the shop rules.` |
| `call listEditProposals '{}'` | `Only the owner can see the edits waiting for him.` |
| `call applyEdit '{"editId":"ED-101"}'` | `Only the owner can apply an edit.` |
| `call refuseEdit '{"editId":"ED-101"}'` | `Only the owner can refuse an edit.` |
| `call readEditProposal '{"editId":"ED-101"}'` (not yours) | `Edit ED-101 was not found.`; your own proposals are readable |
| `call clearProblem '{"problemId":"PR-101"}'` | `Only the owner can clear a problem.` |
| `call eraseCustomer '{"customerId":"CU-001"}'` | `Only the owner can erase a customer.` |
| `call updateWishSenders '{"version":0,"slots":[],"defaultSlot":null}'` | `Only the owner can change the shop rules.` |
| Staff `readSettings '{}'` | Allowed (staff may read the shop rules) |
As the karigar (Vijay Kumar): `createLead`, `listLeads`, `createOrderCopyAndJob` answer `A karigar can only work on their own jobs.`; staff screens give no data.
### UC-24 Audit trail and live updates (with the owner)
After UC-04 to UC-21, sign in as the owner and open the Security log.
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Read the log | Newest first, one line per write by `prabhu`, with the kind, the entity (for example `lead_created`, `LD-2026-214`) and the time in IST. Kinds you should see: `lead_created`, `lead_confirmed`, `lead_work_started`, `lead_lost`, `lead_not_an_order`, `customer_added`, `customer_edited`, `customer_opted_out`, `customer_consent_recorded`, `deletion_request_recorded`, `edit_proposed`, `edit_applied`, `edit_refused`, `edit_voided`, `stock_out`, `piece_state_changed`, `parcel_created_without_job`, `parcel_arrival_recorded`, `parcel_stopped`, `tag_saved`, `tag_sent_back`, `qc_checked`, `problem_raised`, `problem_cleared`, `order_copy_job_created`, `job_accepted`, `job_started`, `job_marked_ready`, `job_handed_over`, `job_cancelled`, `file_attached`, `signed_in` |
| 2 | Try to change or delete an entry | There is no way in the app. As the app database role, `delete from audit_entries` answers `permission denied` |
| 3 | Staff on Leads, owner on Leads. Staff adds a lead | The owner's list updates within about a second, without a reload |
| 4 | Staff on a parcel's tagging, owner opens the same parcel | The owner sees who is on it (presence) and each tag as it is saved |
| 5 | Stop the api (Ctrl+C in its terminal) | The web app shows a reconnecting or offline state; actions are disabled with a reason |
| 6 | Start the api again | The app reconnects and refetches |
Check: `select kind, count(*) from audit_entries where actor_name = 'prabhu' group by 1 order by 1;`
### UC-25 Double clicks and repeats
| Step | Action | Expected |
| --- | --- | --- |
| 1 | Double-click Submit on Add a lead, Add a customer, Record the sale, Save tag | Exactly one record; the repeat returns the same code |
| 2 | Open the same lead or customer in two browsers, change it in one, save in the other | "Someone else changed this lead/customer. Reload and try again." Nothing is overwritten |
| 3 | Sell the same tag from two browsers at once | One sale succeeds; the other is refused "TAG-… is already taken. It was billed a moment ago." |
### UC-26 Prototype-store screens (smoke only)
These screens show demo data kept in the browser and do not write to the database. Open each once, confirm it loads without an error, and do not use it to judge the system: **Convert a lead**, the lead version of **Order copy** (opened from a lead), **Broadcast**, **Catalogue**, **Scrap request**. After using them, `select count(*) from stock_outs;` and `select count(*) from karigar_jobs;` must be unchanged.
## 5. Finish and reset
1. Ask the owner to clear every problem you raised and to switch **Require the edit token** back on (UC-11 step 16).
2. To return to the baseline: `npm run db:reset && npm run db:seed`, then set passwords again (`npm run db:dev-password -- "Sanjay Seth" "counter-2026"` and so on) and recreate `prabhu` from the owner's Staff screen. The scratch step "baseline" in this plan assumes a fresh seed.
## 6. Summary sheet
| Case | Area | Result (pass / fail) | Notes |
| --- | --- | --- | --- |
| UC-01 | Sign in and sign out | | |
| UC-02 | Today home | | |
| UC-03 | Leads: browse | | |
| UC-04 | Add a lead by hand | | |
| UC-05 | Check and keep a lead | | |
| UC-06 | Work, lose, "Not an order" | | |
| UC-07 | Photos on a lead | | |
| UC-08 | Customers: add, search, validate | | |
| UC-09 | Customer edit, consent, deletion | | |
| UC-10 | Showroom stock | | |
| UC-11 | Propose a tag change | | |
| UC-12 | Stock-out | | |
| UC-13 | Parcel arrival | | |
| UC-14 | Tagging | | |
| UC-15 | Checks, send back, re-tag | | |
| UC-16 | Match and release | | |
| UC-17 | Stop the line | | |
| UC-18 | Karigar jobs | | |
| UC-19 | Wishes | | |
| UC-20 | Notifications | | |
| UC-21 | Files and photos | | |
| UC-22 | Scale and weight helpers | | |
| UC-23 | Staff must not | | |
| UC-24 | Audit and live updates | | |
| UC-25 | Repeats and clashes | | |
| UC-26 | Prototype-store screens | | |
## 7. What was verified and what was not
- **Verified on a throwaway copy of the database through the api:** every sentence, code, count and weight in the tables above for UC-02 to UC-25, including the running totals in UC-11, UC-12 and UC-16, and the owner-only refusals in UC-23.
- **Read from the web code, not run in a browser:** button and field labels, the order of the cards, list names and the wording a screen adds around a server sentence. If the screen differs, record it as a finding.
- **Not exercised:** real WhatsApp and Gmail delivery (stubbed locally), SES intake, the owner-only screens, and the prototype-store screens.
- **Easier to follow first:** [staff-walkthrough.md](staff-walkthrough.md) takes one order through all of this in order, with the same data.
- **Known local limits:** the edit code is not readable locally (UC-11 works around it with the owner setting); wish sending is refused until a template is approved (UC-19).
