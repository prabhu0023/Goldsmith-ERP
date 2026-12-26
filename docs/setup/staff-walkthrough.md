# Staff walkthrough: follow one piece of jewellery through the shop
A guided, step-by-step way to understand what the staff role can do and to find out for yourself what is really built. Instead of testing screens one by one, you follow **one order from the first enquiry to the sale**, the way the shop works:
1. A customer asks for something (lead).
2. The shop asks a karigar (goldsmith) to make it (job).
3. The karigar finishes it and sends it back (parcel).
4. Staff weigh it, tag each piece, check each piece, and release it (stock).
5. A customer buys a piece (stock-out). For a wholesale customer priced by touch, the sale goes through an estimate: sales makes it, a second person approves it, finance sells it (see [estimates.md](estimates.md)).
Then you break things on purpose: a parcel that does not add up, a wrong tag, a piece that must stop.
Each stage tells you why it exists, what to click, what you should see, how to confirm it in the database, and what it means if it does not match. The exhaustive version, with every refusal sentence and negative case, is [e2e-test-cases-staff.md](e2e-test-cases-staff.md). Setup: [end-to-end-setup.md](end-to-end-setup.md).
Every expected value below was produced by running the same chain through the api on a throwaway copy of the demo database (job, karigar steps, hand-over, weigh, tag, check, release, sale, and the owner clearing a short parcel), then dropping it. Screen wording comes from the web code. I did not run it in a browser. If a screen differs from this page, that difference is a finding, and the most useful thing you can note down.
## What is built and what is not
Before you start, here is what the repository itself says (`docs/STORY-STATUS.md`: 328 of 586 stories done, 96 partial, 115 not started, 39 later). For the staff role:
| Area | State | What it means for your testing |
| --- | --- | --- |
| Sign-in, sessions, roles | Done | Test fully |
| Today home for staff | Done (one partial: "Work it" opens the lead drawer) | Test fully |
| Leads: list, add by hand, check and keep, work, lost, live updates | Done, with partial gaps on the Decisions card (owner home) | Test fully |
| Customers, consent, deletion request | Done (small partials) | Test fully |
| Showroom stock, piece drawer, search | Done | Test fully |
| Propose a tag change; owner approves | Done, but the owner's WhatsApp code cannot be received locally | Test, using the workaround in stage 11 |
| Stock-out (sale) | Done | Test fully |
| Parcel arrival, tagging, checks, match and release | Done, with partial gaps (live tag updates, notices to the tagger) | Test fully |
| Stop the line | Done (the owner's Decisions card is partial) | Test fully |
| Karigar jobs tracker, order copy without a lead, karigar phone screen | Done with partials (no photo on the order copy page yet) | Test fully |
| Wishes queue and preview | Done; sending needs an approved Meta template | You will see a refusal locally |
| Notifications | Built as operations; the notification centre screen is not built (G21) | In-app list is partial |
| **Convert a lead into an order** (EP-30) | **Not started** | The "Convert a lead" screen is a prototype |
| **Scrap request and decision** (EP-27) | **Not started** | Prototype only |
| **Owner Decisions home** (EP-32) | **Not started** | Prototype screen |
| **Broadcast and Catalogue** (EP-34) | **Not started** | Prototype only |
| **Reports** (EP-35), **scale and printer hardware** (EP-36), **go-live import** (EP-41), **shop setup wizard** (EP-45) | **Not started** | Do not test |
| Pricing (EP-42), staff gamification (EP-43), localisation (EP-44) | Later | Not in v1 |
The full list is in [STORY-STATUS.md](../STORY-STATUS.md). A screen that is "not started" is not a bug in this walkthrough: it simply is not built yet.
## Stage 0: set up your three windows
You need to see three things at once, because every stage ends by checking the database.
| Window | What it is |
| --- | --- |
| A. Staff browser | `http://localhost:3000`, signed in as `prabhu` (phone `8637694168`) |
| B. Owner browser | A private window on the same address, signed in as Sanjay Seth (`98410 33333`, password `counter-2026`) |
| C. Terminal | `docker exec -it goldsmith-erp-postgres-1 psql -U postgres -d goldsmith_dev` for SQL checks. Keep the api terminal next to it: every action prints one JSON line there (`operation`, `role`, `outcome`) |
For the karigar steps (stage 5) open a third browser profile or window, narrow like a phone, and sign in as Lakshmi Devi (`98400 10101`, `counter-2026`).
Make sure the app is running (`npm run dev`, or `bash scripts/run-backend.sh` and `bash scripts/run-frontend.sh`) and you start from a fresh seed. To reset: `npm run db:reset && npm run db:seed`, then set passwords again (`npm run db:dev-password -- "<name>" "counter-2026"` for each user) and recreate `prabhu` from the owner's Staff screen.
Write down these baseline numbers now, so you can see them move later:
```sql
select status, count(*) from pieces group by 1 order by 1;      -- billed 23, draft 14, in_stock 42, with_owner 13
select balance_units from metal_pools;                           -- 8125800 (812.5800 g)
select count(*) from leads;                                      -- 11
select max(code) from stock_outs;                                -- SO-108
select code from karigar_jobs order by code desc limit 1;        -- MO-2026-125
select code from parcels order by code desc limit 1;             -- BATCH-2026-046
```
## Stage 1: sign in and read the Today screen
**Why it exists.** Staff open the app and need to know what to do next without asking anyone.
**Do.**
1. Window A: sign in with phone `8637694168`. Try a wrong password once first.
2. Read the left menu, then the Today screen top to bottom.
**You should see.**
- A wrong password gives "Phone number or password is wrong." and nothing else.
- Menu: Work (Today, Leads, Stock, Stock-out, On approval, Estimates, Sets, Parcels, Karigar jobs, Customers) and Outreach (Broadcast, Catalogue). No owner screens. Stock-out is in the menu only for staff in the finance team (the seeded staff are in sales and finance); Estimates is in the menu for every staff member.
- Today cards in this order: three red late-lead cards (LD-2026-207, 208, 213), "1 more lead is close to or past the limit", a stopped parcel BATCH-2026-044 "138 mg short", a stopped job MO-2026-118 (Vijay Kumar), untagged cards for BATCH-2026-043 (9 pieces) and BATCH-2026-045 (5 pieces), and "BATCH-2026-046 is fully tagged and ready to match".
- Figures: pure gold on the floor `1847.2000` g, sellable 42, held back 27, out today 0.
**Understand it.** Today is a to-do list the server builds from the live data: late leads first (the owner decided leads come first), then parcels that need attention. The browser never sorts it. Each card's button takes you to the screen where you fix that item.
**Confirm.** `select status, count(*) from pieces group by 1;` matches the baseline. Sellable 42 is the `in_stock` count; held back 27 is `draft` plus `with_owner`.
**If it is wrong.** Different cards usually mean the database was not freshly seeded, or you ran other tests first. Reset and compare again.
Try this too: type `TAG-7702` into the piece search (one piece, 36.2000 g gross, 5.0000 g stones, 31.2000 g pure gold). Search `ts4f5t`: the same piece, because a HUID matches in any case. Search `7702`: nothing, because the search only matches a whole tag, a whole HUID, or part of a name.
## Stage 2: a customer enquires (customers and leads)
**Why it exists.** Every sale starts with a person. The shop keeps a customer record (with their consent to be messaged) and a lead for each thing they ask for.
**Do, part 1: the customer.**
1. Open **Customers**. Read the list (8 people). Try the group filter **Wholesale**: only Sri Murugan Jewellers, marked "Not opted in".
2. Search `anita`: nobody. Press add customer.
3. Enter: name `Anita Desai`, phone `98765 01234`, city `Chennai`, address `12 Usman Road, T Nagar`, group `VIP Bridal`, birthday = **today's day and month**, anniversary 14 February, notes `Prefers antique finish`, consent source "At the counter". Save.
4. Add another customer named `Anita Duplicate` with phone `+91 98765-01234`.
**You should see.**
- A new customer, `CU-009`, opted in. You can now find it by `anita`, by `01234` and by `Chennai`.
- The duplicate is refused: "A customer with this phone number already exists." with a link to the existing record. The phone matches on its digits, so different punctuation does not fool it.
**Confirm.**
```sql
select code, name, phone, customer_group, opted_in from customers where code = 'CU-009';  -- phone stored as +919876501234
select kind, source, channel from consent_events where customer_id = (select id from customers where code = 'CU-009');  -- opt_in | counter | whatsapp
```
**Do, part 2: the lead.**
5. Open **Leads**. Read the three lists: Needs a glance 3, Being worked 4, All 11. Open LD-2026-208 (Sharma wedding, read automatically): the original WhatsApp message is shown with the fields the system pulled out, and the unsure ones are marked "check this".
6. Add a lead by hand. Name `Meenakshi Subramanian`, phone `+91 94440 22189`, line 1 `Polki choker`, style `Kundan`, quantity 2, about 45.5 g each; line 2 `Matching jhumka`, quantity 1; needed by a date two weeks ahead; note `Likes green meena`. Before saving, try leaving the name empty, then no items, then an empty item name, then 12.34567 g.
**You should see.**
- Each bad attempt is refused with its own sentence: "Add the customer name.", "Add at least one item.", "Say what each line is.", "Enter grams with up to four decimals, e.g. 12.3456".
- The good lead gets the next code (`LD-2026-214`), source `counter`, state **opened**, your name as taker, "within time · 8 h left". The owner's window shows it within about a second without a reload.
**Confirm.**
```sql
select l.code, l.source, l.state, u.name as taken_by from leads l left join users u on u.id = l.taken_by order by l.code desc limit 1;
select kind, actor_name, entity_id from audit_entries order by at desc limit 1;     -- lead_created | prabhu | LD-2026-214
```
**Understand it.** A lead is not a customer. A lead is one request; the customer record is matched by phone. A counter lead is trusted straight away, so it starts "opened"; a lead that arrived by WhatsApp or email and was read by the system starts "needs a glance", because a person must confirm what the system read.
**If it is wrong.** If the new lead is not live on the owner's screen, the live channel is down: check the api terminal for `[live] channel started` and reload both windows.
## Stage 3: work the leads
**Why it exists.** Each lead has an 8-hour clock (the shop's response promise). Late leads alert the owner. Staff move a lead forward or close it.
**Do.**
1. Open LD-2026-208 from its Today card ("Check it"). Clear the name and press **Check and keep**: refused with "Add the customer name." Put it back; remove all items: "Add at least one item the customer wants." Restore everything and keep it.
2. Open LD-2026-213 and press the work button. Then try the same on LD-2026-207 (still needs a glance).
3. Open LD-2026-209 and press **Mark lost** with no reason, then with `Price too high`.
4. Mark LD-2026-207 **Not an order**. Try to mark converted lead LD-2026-201 lost.
**You should see.**
- Keeping 208: state becomes opened and "read cleanly"; the Needs a glance count drops by one.
- Working 213: state **being worked**, the clock stops, its Today card disappears, and the first taker (Deepak Rao) keeps the credit.
- LD-2026-207 refuses "Check and keep this lead first."
- Mark lost: "Say why the lead was lost." then success; the reason shows on the lead.
- LD-2026-201: "A converted lead cannot be marked lost."
**Confirm.** `select code, state, lost_reason from leads where code in ('LD-2026-208','LD-2026-213','LD-2026-209','LD-2026-207');` Audit kinds: `lead_confirmed`, `lead_work_started`, `lead_lost`, `lead_not_an_order`.
**Not built here.** A lead that is "worked" cannot yet turn into an order from its screen: that is lead conversion (EP-30, not started). Stage 4 starts the order from the order copy page instead.
## Stage 4: ask a karigar to make it (order copy and job)
**Why it exists.** The shop does not make jewellery. It gives gold to a karigar with a brief. The gold leaves the shop's metal pool, so this step moves real value.
**Do.**
1. Open **Karigar jobs** and read the board: lanes Sent, Accepted, On the bench, Ready, plus an Overdue list. Filter to one karigar and back.
2. Open **Order copy to a karigar** (from the Karigar jobs screen, or go to `http://localhost:3000/order-copy`).
3. Fill: What it is `Chettinad temple haram pair`; How many `2`; Category `Temple Haram`; Style `Chettinad`; Purity `22K`; brief `Chettinad finish, two pieces`; Finished piece should weigh `80` g; Gold inside it, after stones `72` g; Allowed to be off by `0.5` g; Who makes it `Lakshmi Devi`; Due date two weeks ahead; and the gold you hand over (the screen suggests a figure from the target plus the karigar's wastage allowance; accept it).
4. Before sending, try: no karigar, quantity 0, negative gold, net weight above gross.
5. Press **Send the order copy**.
**You should see.**
- Refusals: "Pick who makes it.", "How many pieces? Enter a whole number.", "Gold issued cannot be negative.", "The gold inside cannot be more than the whole piece."
- A new job, `MO-2026-126`, in the **Sent** lane. The metal pool balance falls by exactly the gold you handed over.
**Confirm.**
```sql
select code, status, due_date from karigar_jobs where code = 'MO-2026-126';    -- sent
select balance_units from metal_pools;                                           -- was 8125800, now lower by the issued gold
select kind, actor_name from audit_entries order by at desc limit 1;            -- order_copy_job_created
```
**Understand it.** The job and the gold issue happen in one transaction: either both are recorded or neither. The allowance (for Lakshmi Devi 0.7%) is copied onto the job when it is sent, so changing the karigar's allowance later never changes a job already sent.
**If it is wrong.** If the order copy page opens from a lead and looks different, that is the prototype builder (the lead route waits for EP-30). Open `/order-copy` directly without a lead.
## Stage 5: the karigar works (phone window)
**Why it exists.** The karigar has no desk. They answer on their phone: will I make it, am I working on it, is it ready.
**Do.** In the phone-sized window, signed in as Lakshmi Devi:
1. Find the job under **Jobs**. Open it. Read "Will you make this?" with the date prefilled from the due date. Press **Accept this job** with a date from today on.
2. Under "Where is it now?" press **Working on it** (add the note `Casting done`).
3. Press **Ready for checking**.
4. Do not press "Sent to the showroom" yet.
Back in window A, watch **Karigar jobs**: the card moves Sent, Accepted, On the bench, Ready, by itself.
**You should see.** Each press moves the card live on the staff board. A date in the past is refused: "Pick a date from today on." Skipping a step is not possible: only the next rung can be pressed. The Gold tab shows the gold with her.
**Confirm.** `select code, status from karigar_jobs where code = 'MO-2026-126';` goes `accepted`, `on_bench`, `ready`. Audit: `job_accepted`, `job_started`, `job_marked_ready`.
**Understand it.** A karigar can only act on their own jobs; the same screens, called for someone else's job, answer "A karigar can only work on their own jobs." Staff may also press these steps for the karigar (for example when the karigar phones in).
## Stage 6: the work comes back (hand over and weigh)
**Why it exists.** Gold must be accounted for. When the karigar hands the work over, staff weigh the whole parcel. That weighing is the number every tag must later add up to.
**Do.**
1. Window A, Karigar jobs: on the Ready card press **Handed over** (or let the karigar press "Sent to the showroom").
2. Open **Parcels**. The new parcel is at the top (`BATCH-2026-047`), stage 1.
3. Open it. Weigh: scale `Bench balance`, everything on the tray together `79.8` g, of that the stones `7.5` g. What is inside: Temple Haram, count 2. Try first with stones `50` and gross `10`, with five decimals, with no scale, and with an empty list.
4. Open the parcel for tagging.
**You should see.**
- Hand over: the job leaves the board (status handed over) and a parcel is created.
- Refusals: "Stones cannot weigh more than the whole parcel.", "Enter grams with up to four decimals, e.g. 12.3456", "Pick the scale this was weighed on.", "List what is inside the parcel."
- After weighing: the pure gold line reads `72.3000` g (79.8 minus 7.5). Weighing the same parcel again says "This parcel has already been weighed."
**Confirm.** `select code, stage, status from parcels order by code desc limit 1;` gives stage 2 after the weighing. Audit: `job_handed_over`, `parcel_created`, `parcel_arrival_recorded`.
**Understand it.** A parcel can also arrive with no job ("Weigh the whole thing first, then say what is inside"). Both ways end at the same tagging screen.
## Stage 7: tag each piece
**Why it exists.** Each piece in the parcel gets its own tag number, weights, hallmark ID and photos. After this step the shop can sell it.
**Do.** On the tagging screen, tag two pieces. The tag number is filled for you.
| Piece | Kind | Name | HUID | Purity | Style | Collection | Stones | On the scale | Gross g | Stones g |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Temple Haram | Chettinad Haram One | `WK11AA` | 22K | Chettinad | Festive Bridal 2026 | 3 | Bench balance | `40.2` | `3.8` |
| 2 | Temple Haram | Chettinad Haram Two | `WK22BB` | 22K | Chettinad | Festive Bridal 2026 | 3 | Bench balance | `39.6` | `3.7` |
Try first: no name, stones heavier than the piece, HUID `AB12`, the same tag number twice, the same HUID twice, and a third piece. Attach a photo (any JPEG from `packages/web/src/assets/images/`).
**You should see.**
- "Name the piece.", "Stones cannot weigh more than the piece.", "A HUID is 6 letters and digits, like 9X82K1.", "TAG-… is already used on another piece.", "WK11AA is already on TAG-….", and for the third piece "All 2 Temple Haram on the list are already tagged."
- Progress "1 of 2 tagged", then "2 of 2 tagged". Each piece is a **draft**: not yet for sale.
- Pure gold of piece 1 reads `36.4000` g (40.2 minus 3.8).
- A text or PDF file as a photo is refused: "Only JPEG, PNG and WebP images can be uploaded." Over 10 MB: "The file is larger than 10 MB, the largest allowed."
**Confirm.** `select tag_no, status, gross_units, stone_units, huid from pieces where huid in ('WK11AA','WK22BB');` gives status `draft`, gross `402000` and `396000`. Weights are whole numbers of 0.0001 g, so there is never a rounding error. Audit kind `tag_saved`.
**Understand it.** The server counts every tag against the list you typed in stage 6, under a lock, so two staff tagging at once cannot over-tag. Open the same parcel in the owner window to see a tag appear live.
## Stage 8: check each piece
**Why it exists.** A second look: re-weigh the piece, confirm the scale agrees, the hallmark is real, and nothing is deducted.
**Do.** For each piece, open its check ("Check this piece"). It shows what the tag said and asks for "You re-weigh" and three things to confirm.
1. Piece 1: tick only two boxes. Then tick all three but re-weigh `40.19`. Then re-weigh `40.2` with all three ticked.
2. Piece 2: press **send back**, reason `Photo missing`. Try to check it. Then re-tag it (save it again with the same values) and check it with re-weigh `39.6`.
**You should see.**
- "Confirm all three checks first."
- "Differs by 10 mg. Send the tag back to be weighed again."
- Then "This piece is checked."
- After the send-back: the piece shows who sent it back, why and when; checking it says "This piece was sent back. Re-tag it before checking." Re-tagging clears the send-back.
- "2 of 2 tagged, 2 checked."
**Confirm.** `select tag_no, status from pieces where huid in ('WK11AA','WK22BB');` still `draft`. Audit: `qc_checked` twice, `tag_sent_back`, `tag_saved`.
**Understand it.** A check must be exactly equal to the tag, to the last 0.0001 g. Nothing is rounded.
## Stage 9: match and release (the happy path)
**Why it exists.** This is the gold gate. A parcel only reaches stock when the tags add up to what the parcel weighed.
**Do.**
1. Open the match screen for the parcel. Read it: what the parcel said, what the tags say, the gap on gross, stones and pure gold, and the verdict.
2. Press release.
**You should see.**
- Verdict **exact**: tags add up to gross `79.8000` g and stones `7.5000` g, every gap `0.0000`.
- After release: the parcel leaves the Parcels list; both pieces become **in stock**; the stock count rises by 2; the job remains handed over.
- Releasing again: "This parcel has already been released."
- If you try to release before every piece is checked: "Check every piece before releasing the parcel."
**Confirm.**
```sql
select code, stage, status, verdict from parcels order by code desc limit 1;     -- released | exact
select tag_no, status from pieces where huid in ('WK11AA','WK22BB');            -- in_stock, in_stock
select kind, entity_id from audit_entries order by at desc limit 4;               -- piece_state_changed ...
```
Also release the seeded parcel BATCH-2026-046 (exact, all four checked) and watch its "ready to match" card leave Today.
## Stage 10: the piece is stock; sell it
**Why it exists.** A sale takes pieces off the showroom floor for good and credits one seller.
**Do.**
1. Open **Stock**. Search the new tag, then search `WK11AA`. Open the piece: weights, purity, who made it (Lakshmi Devi), the parcel it came in, photos, edit history.
2. Open **Stock-out** (finance team only; the seeded staff have it). To sell an approved estimate instead, pick it under "From an approved estimate": its pieces fill the list and lock, and both IDs show. Try, one at a time: no tags; a tag that does not exist; `TAG-9404` (a draft); `TAG-8320` (already sold); no reference; no invoice.
3. Sell the piece: add its tag, seller yourself (or Rajesh), reference `REF-2026-1182`, invoice `INV-2026-0855`. Press record.
4. Try to add the same tag again.
**You should see.**
- "Add the pieces that are leaving.", "No piece with that tag.", "TAG-9404 is not in stock.", "TAG-8320 is already taken. It was billed a moment ago.", "Enter the reference number.", "Enter the tax invoice number from your billing book."
- The sale gets the next number (`SO-109`); the piece is **billed**; Today shows sold-today figures; the stock count falls.
- Adding the tag again: "<tag> is already taken. It was billed a moment ago."
- There is no price anywhere: pricing is switched off (EP-42 is later). A request with an amount field is refused.
**Confirm.**
```sql
select s.code, s.billing_ref, s.invoice_no, count(p.*) from stock_outs s join stock_out_pieces p on p.stock_out_id = s.id group by 1,2,3 order by s.code desc limit 1;
select tag_no, status from pieces where huid = 'WK11AA';                         -- billed
```
Audit: `stock_out` and one `piece_state_changed`. A sale cannot be undone from the app. You have now followed one order from enquiry to sale.
## Stage 11: when things go wrong
Now break the flow on purpose. Each exercise shows how the shop protects itself.
### 11a. A parcel that does not add up
1. Receive a new parcel with no job: karigar Vijay Kumar, Bench balance, gross `100`, stones `5`, Temple Haram x 1.
2. Tag one piece: Temple Haram, name `Mismatch Test`, HUID `MM11MM`, gross `99.99`, stones `5`.
**You should see.** Verdict **mismatch**, gap `-0.0100` g ("10 mg short"). The parcel is **stopped** immediately; Today shows "Parcel from Vijay Kumar is 10 mg short". Staff pressing release get "The weights do not agree. Only the owner can clear this." On a stopped parcel staff cannot tag: "This parcel is stopped. Only the owner can start it again."
3. Owner window: the owner can send the parcel back, ask for a re-check of one tag, or **accept the loss**. Try accepting with no reason ("Say why this loss is acceptable. It is kept against your name."), then with a reason. A staff member trying it gets "Only the owner can accept a loss."
**You should see after the owner accepts.** The parcel is released with the loss booked (resolution `loss_accepted`) and its piece goes straight into stock. That is why the owner is the only person who can do it: it writes off gold.
Same idea for the seeded stopped parcel BATCH-2026-044 (138 mg short).
### 11b. Fix a wrong tag (propose, owner decides)
1. Open piece `TAG-7703` (Kasu Mala, 27.7000 g gross). Press **Edit tag**. Change gross weight to `27.65`, reason `Re-weighed on the 0.0001 g scale`.
2. First try: reason `ab` ("Say why. The owner will read this."), the current value `27.7` ("That is already the gross weight."), `27.65432` ("Type the new weight in grams, up to four decimals."), stone weight `30` ("Stones cannot weigh more than the piece."), HUID `AB12`, stone count `2.5` ("Stone count must be a whole number."). On a draft piece: "TAG-9404 is not in stock, so it cannot be edited." On TAG-8841 (already has an open edit): "An edit is already waiting for the owner on TAG-8841."
3. Staff cannot change the weight themselves; the proposal goes to the owner and the piece stays sellable meanwhile.
4. Owner window: open the waiting edits, agree. The system sends a 6-digit code to the **owner's WhatsApp**. **Locally nothing is sent**: the api log only says `[edit-token stub] code for ED-103 ...`, so you cannot read the code. To finish the exercise, as the owner open Shop settings and switch off "Require the edit token", then apply the edit.
**You should see.** TAG-7703 gross `27.6500` g; the edit history shows `27.7000` to `27.6500`, change `-0.0500` g, net `24.5000` to `24.4500` g, proposed by you, decided by Sanjay Seth. Pure gold on the floor falls by `0.0500` g. Refusing an edit needs no reason. Afterwards switch the setting back on.
**Understand it.** Weights never change silently: every change is proposed by one person, decided by another, and logged. If a piece is sold or scrapped while an edit is open, the edit is voided in the same transaction (try it: propose a stone count of `4` on `TAG-7706`, then sell TAG-7706; the edit shows **void**, reason "sold").
### 11c. Stop the line
1. On `TAG-7703` use **Stop the line** with text `Clasp is loose, do not sell` (at least 3 characters; empty or `ab` gives "Say what is wrong.").
2. Try to sell it, and to propose an edit on it.
3. Raise one on parcel `BATCH-2026-043` and on job `MO-2026-122`. Try a billed piece (`TAG-8320`).
**You should see.** The piece is stopped: "This piece is stopped. Only the owner can start it again." for every move. The owner gets a notice. A billed piece: "A closed piece cannot be stopped." Staff cannot clear: "Only the owner can clear a problem." The owner clears it from his window, and the piece returns to **in stock**. Ask the owner to clear all you raised before moving on.
## Stage 12: aftercare (wishes, consent, notifications)
**Why it exists.** Customers are greeted on their birthday and anniversary, only if they agreed to be messaged.
**Do.**
1. Customers, open Anita Desai (CU-009). Press **Record opt-out**, then record it again, then **Record consent** from "On a form". Read the consent history.
2. Open the wishes list (due today). Anita (birthday today) is listed with "opted in · auto-send is off". Open the preview, then press **Send now**.
3. Open your notification list.
**You should see.**
- Opt-out once: recorded; a second opt-out writes nothing new. History (newest first): `opt_in` form, `opt_out` counter, `opt_in` counter, each with your name, channel `whatsapp`.
- Preview: "Happy birthday Anita! Warm wishes from all of us at Jai Gulab Dev. Do visit — we would love to show you something special."
- Send now is **refused locally**: "The WhatsApp template wish_birthday is not approved yet, so this message was not sent." There is no Meta account in this setup, so this is the correct local result. A real send needs WhatsApp mode and approved templates ([whatsapp.md](whatsapp.md)).
- Notifications are the in-app notices from the earlier stages, for example "Job MO-2026-126 (...) is now handed over". Email and WhatsApp copies are not delivered locally; the api log shows `[whatsapp stub]` lines.
**Confirm.** `select kind, source from consent_events where customer_id = (select id from customers where code = 'CU-009') order by seq desc;`
## Stage 13: control and traceability
**Why it exists.** Staff must be unable to do owner things, and everything must leave a trail.
**Do.**
1. In window A try the owner addresses: `/security`, `/shop-settings`, `/staff-directory`, `/metal-pool`.
2. In window B (owner) open the **Security log**.
3. Optionally, in a terminal, call an owner operation as staff (steps in [e2e-test-cases-staff.md, UC-23](e2e-test-cases-staff.md#uc-23-what-staff-must-not-be-able-to-do)).
**You should see.** Each owner address shows Today with "You do not have access to <screen>. Showing Today." The security log lists every write you made, newest first, with your name, the kind and the record, for example `lead_created` for `LD-2026-214`, `stock_out` for `SO-109`, `edit_applied` for `ED-103`, `qc_checked`, `parcel_stopped`, `problem_raised`. Entries cannot be changed or removed: as the app database role, `delete from audit_entries` answers `permission denied`.
**Confirm.** `select kind, count(*) from audit_entries where actor_name = 'prabhu' group by 1 order by 1;`
## Stage 14: two people at once
**Why it exists.** Shops are busy; two people will touch the same record.
**Do.**
1. Open the same lead in two windows. Change and save it in one. Save the other from the old screen.
2. Open the same customer in two windows and do the same.
3. In two windows add the same tag to a stock-out and record both.
4. Double-click Submit on Add a lead.
**You should see.** The second save is refused: "Someone else changed this lead. Reload and try again." (customer: "... this customer ..."). The second sale of the same tag is refused as already billed. A double-click creates one lead, not two (a repeat of the same request returns the same code).
## What to report
Keep a short list while you go:
| Stage | What I did | Expected (from this page) | What I saw | Built or not? |
| --- | --- | --- | --- | --- |
Mark "Not built" only when the page above lists the screen as not started or a step says the local setup cannot do it (the edit code, WhatsApp sending). Anything else that differs is a defect to report with the stage number, the exact sentence on the screen, and the api log line for that moment.
## Where to go next
- Every refusal sentence and negative case: [e2e-test-cases-staff.md](e2e-test-cases-staff.md).
- How each screen reads and writes data: [web-data.md](web-data.md).
- The owner's half of the same flows: [edits.md](edits.md), [match-gate.md](match-gate.md), [problems.md](problems.md), [stock-out.md](stock-out.md), [parcels.md](parcels.md), [karigar-portal.md](karigar-portal.md).
