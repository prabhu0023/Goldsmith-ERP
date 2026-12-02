# Stock and piece lifecycle (EP-22)

## Lane-a two-browser run

The automated two-client check is `packages/api/test/stock/live-stock.test.ts` (two `LiveClient` browsers against the real app, every run). This section records the manual run in two real browsers on lane a (EP-22-S7 AC1, AC2, AC4, S10 AC2; EP-07-S11 AC4, S12 AC1).

Setup, from the `ep22-stock` worktree (`LANE=a`: web 3001, api 4001, database `goldsmith_dev_a`):

```bash
npm run db:reset && npm run db:seed
npm run db:dev-password -- "Rajesh Verma" counter-2026
npm run db:dev-password -- "Deepak Rao" counter-2026
npm run db:dev-password -- "Sanjay Seth" counter-2026
npm run dev
# Sign in Deepak and the owner with curl (cookie jars), then give the seed a design (FU-070: it has none):
curl -s -c /tmp/deepak.jar -X POST localhost:4001/api/auth/signIn -H 'content-type: application/json' \
  -d '{"phone":"+91 98410 22222","password":"counter-2026"}'
curl -s -c /tmp/sanjay.jar -X POST localhost:4001/api/auth/signIn -H 'content-type: application/json' \
  -d '{"phone":"+91 98410 33333","password":"counter-2026"}'
curl -s -b /tmp/sanjay.jar -X POST localhost:4001/api/ops/createDesign -H 'content-type: application/json' \
  -H 'Idempotency-Key: run-1' -d '{"name":"Peacock Ruby Pendant","categoryId":"CAT-009","styleId":"STY-005"}'   # DS-001
curl -s -b /tmp/sanjay.jar -X POST localhost:4001/api/ops/setPieceDesign -H 'content-type: application/json' \
  -H 'Idempotency-Key: run-2' -d '{"tagNo":"TAG-7914","designId":"DS-001","version":1}'
```

Two isolated Chrome contexts (no shared cookies or storage) on http://localhost:3001: Rajesh Verma in one and Deepak Rao in the other, each signed in and on `stock`. Pieces are billed through the dev-only route `POST /api/dev/stock/transition` (outside production only, staff or owner, runs Update Piece state with operation `dev_transition`) with Deepak's cookie, because the sale screen is EP-26:

```bash
curl -s -b /tmp/deepak.jar -X POST localhost:4001/api/dev/stock/transition \
  -H 'content-type: application/json' -d '{"tagNo":"TAG-8841","to":"billed"}'
```

Run of 2 Dec 2026 (UTC), Chrome through chrome-devtools, times from the same machine clock (the page's `Date.now()` from a MutationObserver, the shell's before the curl):

| Step | What Rajesh's browser showed | Time |
| --- | --- | --- |
| Opened `stock` | "42 pieces you can sell · 1,847.2000 g pure gold on the floor"; chips "Can sell · 42", "With QC · 27", "Sold out · 1", "Billed · 23"; no prototype notice | |
| Opened TAG-8841 | "PURE GOLD IN THIS PIECE 41.5900 g", "48.6500 g on the scale, minus 7.0600 g of stones, pearls and lac", "In showcase · 13 days old", "BIS hallmark 9X82K1", "Made by Mahesh Soni (KG-02)", "Came in with BATCH-2026-041", "Days in stock 13 days" | |
| Deepak billed TAG-8841 (curl sent 20:03:40.410, answered 20:03:40.475) | TAG-8841 left the Can sell list; chips "Can sell · 41", "Billed · 24" | 404 ms after the request was sent |
| Same | The open drawer read "Billed · locked" and "Sold by Deepak Rao just now" | 420 ms |
| Same, a moment later | Header "41 pieces you can sell · 1,805.6100 g pure gold on the floor" | under 1 s |
| Rajesh's page set offline (DevTools network "Offline"); Deepak billed TAG-8797 and TAG-8728 | Banner "You are offline. What you see may be out of date. Changes need the server."; both cards still shown | |
| Network back | Banner cleared at 20:08:29.370; both cards gone 36 ms later; "Can sell · 39", "Billed · 26", "39 pieces you can sell · 1,659.0591 g pure gold on the floor" | |
| Sold out chip | "Peacock Ruby Pendant", "TAG-7914 · 22K · Antique", "Sold out", "Order another from Mahesh" (no "Asked for": the seed has no lead for DS-001) | |
| Order another from Mahesh | The wired order copy opened with "Reorder of design DS-001. Weights are typed fresh, never copied." | |

Deepak's own browser kept TAG-8841 and "Can sell · 42": the event is not sent to the person who caused it (EP-07-S11 AC4), and a sale made in his browser takes its result from the API answer. The curl billing was outside his browser, so nothing refetched there. The DevTools offline switch also sets `navigator.onLine` to false, so the banner said "You are offline" rather than "Reconnecting…"; the automated test covers the "Reconnecting…" path with a cut stream.
