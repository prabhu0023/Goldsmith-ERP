# Shop settings (EP-13)

The shop's rules in one row per shop (D7): the lead timer, who hears about a late lead, the owner's notification channels (EP-11 adds the staff and karigar channels), the edit-code rule, auto-send wishes, the ageing threshold and the pricing flag. The server stores, checks, audits and pushes them; the owner changes them on the `shop-settings` page, on the `decisions` rules panel and with the `wishes` switch. Epic: [EP-13](../epics/EP-13-shop-settings.md). Stories and their status: [EP-13-stories.md](../stories/EP-13-stories.md).

Code:

- Contract, keys, defaults and sentences: `packages/shared/src/contract/settings-contract.ts` (`SETTING_KEYS`, `SETTING_VALUE_SCHEMAS`, `SETTING_DEFAULTS`, `SETTING_MESSAGES`, `settingChangeSummary`).
- Permissions: `packages/shared/src/permissions/permissions.ts` (`readSettings`, `setSetting`, `listSettingChanges`). Live topic: `settings.changed` in `packages/shared/src/live/live-catalogue.ts`.
- Server: `packages/api/src/settings/` (`settings-store.ts` with `readShopSettings`, `read-settings.ts`, `set-setting.ts`, `list-setting-changes.ts`). The lead SLA job and the 9 am wishes job read through `readShopSettings`.
- Storage: `packages/api/migrations/20261201T1802_ep13_shop_settings.sql` (`ageing_threshold_days`, `version`, `updated_at`, `updated_by`) and `20261201T1814_ep13_settings_updated_by_shop.sql` (the `updated_by` key is matched to the shop).
- Web: `packages/web/src/components/settings/ShopSettings.tsx` (route `shop-settings`, owner rail after "Scales & rules"; includes "How staff hear" and "How karigars hear"), `ShopRules.tsx` (also the `decisions` rules panel), `AutoSendWishesSwitch.tsx` (also on `wishes`), `settings-queries.ts`. `packages/web/src/shell/pricing.ts` `usePricingEnabled` feeds `ValueSlot`.

Operations, inputs and error sentences: [api.md](api.md#audit-log-and-settings-ep-06-ep-13).

## Decisions

Answered by the owner on 2026-11-28, and one on 2026-12-02 after the rebase onto EP-11.

| Question | Answer | What it means here |
| --- | --- | --- |
| A2 lead timer | Clock hours; the shop has no fixed hours | EP-13-S11 (shop hours and holidays) is deferred. The field reads "A lead is late after [8] hours (clock hours)". `leadSlaCounting` is always `clock_hours`. |
| A3 late-lead audience | A setting | `lateLeadAudience` is `staff_then_owner` ("Staff first, then me") or `owner_only` ("Only me"). |
| G18 edit code | The owner may switch it off | `requireEditToken` accepts true and false. |
| G5 ageing threshold | One number for all pieces, empty at first | `ageingThresholdDays` is a whole number above 0, or null ("Not set"). No hidden default. |
| All channels off | One must stay on | All three off answers `rule_refused` "Keep at least one way to reach you switched on." and nothing changes. |
| Wish send time | Fixed at 9 am | No `wishSendTime` key; the switch reads "Send wishes automatically at 9 am". |
| G26 "Setting changed" | Accepted | Topic `settings.changed`, entity `setting` (id = the key, version = the row version), to staff and owner. The web refetches `readSettings`, `listSettingChanges` and `listLeads`. |
| Staff and karigar channels all off (asked 2026-12-02) | One must stay on, as for the owner | `staffNotifyChannels` or `karigarNotifyChannels` with all three off answers `rule_refused` "Keep at least one way to reach them switched on.". EP-11 still gives every recipient an app row. |
| G12 who may change | The owner only, every key | Staff and karigars get `forbidden` "Only the owner can change the shop rules.". |

Other choices made while building:

- `setSetting` (EP-06) was extended rather than a second "update setting" operation added. It takes the `version` the caller read; another version answers 409 `conflict` "This rule was changed a moment ago. Check and save again.".
- The audit summary is "<key> <before> → <after>" ("leadSlaHours 8 → 6", "ageingThresholdDays (empty) → 90"). A save of the stored value writes nothing and keeps the version.
- A lead timer below 1 (0.5, 0, -1) is `rule_refused` "The lead timer must be at least 1 hour."; 1.5 is `validation` "The lead timer is a whole number of hours.".
- `readSettings` names the location ("Main shop") but returns no id (FU-060).
- One version covers the whole settings row, not each key: any accepted save bumps it. A second tab or session holding an older read gets the conflict sentence even when it saves a different key; the conflict refetches `readSettings`, so saving again works. Per-key versions are not built.
- A missing settings row answers `SETTING_DEFAULTS` with version 0 and logs `[api] settings row missing for shop <id>; using defaults`. The page shows those rules but cannot save them: `setSetting` refuses version 0 as `validation` on `version` (the contract needs 1 or more), and any other version fails with a server error because there is no row to update. The `create_shop_defaults()` trigger creates the row with each shop, so this only happens if the row was removed by hand.
- On the web a refused save shows the server's sentence beside its field and the field shows the stored value again. A save that may not have reached the server keeps the typed text for "Try again".
- `usePricingEnabled` is false outside the signed-in shell, for a karigar, without a query cache and until `readSettings` has answered, so the sockets never flash on.

## Acceptance map

Test files: api `packages/api/test/...`, shared `packages/shared/test/...`, web `packages/web/src/...`.

| Story | Criteria | Tests |
| --- | --- | --- |
| S1 | AC1 to AC6, session shop | api `settings/read-settings.test.ts` "EP-13-S1 AC1" to "AC6"; AC5 also `jobs/lead-sla.test.ts`, `jobs/wishes.test.ts` "EP-13-S1 AC5"; shared `settings-contract.test.ts` (defaults) |
| S2 | AC1 to AC6 | api `settings/set-setting.test.ts` "EP-13-S2 AC1" to "AC6"; shared `permissions.test.ts` "EP-13" |
| S3 | AC1 to AC3, AC5 | api `audit/settings-audit.test.ts` "EP-13-S3 AC1", "AC2", "AC3", "AC5" |
| S3 | AC4 | api `settings/list-setting-changes.test.ts` "EP-13-S3 AC4"; web `components/settings/shop-settings.test.tsx` "EP-13-S3 AC4" |
| S4 | AC2 to AC4 | api `set-setting.test.ts` "EP-13-S4 AC2", "AC3"; `jobs/lead-sla.test.ts` "EP-13-S4 AC4"; web `shop-settings.test.tsx` "EP-13-S13 AC3, EP-13-S4 AC2". AC1 (inbox) and AC5 wait for EP-28 (FU-056) |
| S5 | AC1 to AC4 | api `set-setting.test.ts` "EP-13-S5 AC1", "AC4"; AC2, AC3 by EP-11: `notifications/event-rules.test.ts` "AC3: with owner_only only Sanjay hears", `notifications/lead-escalation.test.ts` |
| S6 | AC1, AC2, AC4 | api `set-setting.test.ts` "EP-13-S6 AC1", "AC4"; AC2 by EP-11: `notifications/notification-store.test.ts` "AC2: once he switches email on"; web `shop-settings.test.tsx` "EP-13-S6 AC4". AC3 waits for EP-25 (FU-050) |
| S7 | AC1, AC2, AC5; AC3, AC4 dropped | api `set-setting.test.ts` "EP-13-S7 AC1", "AC2", "AC3/AC4 n/a"; `jobs/wishes.test.ts` "EP-13-S7 AC5"; `wishes/wishes-auto-send.test.ts` "EP-13-S7 AC1" (the send, EP-33; FU-059 closed); web `shop-settings.test.tsx` "EP-13-S7 AC2" |
| S8 | AC1, AC4 | api `set-setting.test.ts` "EP-13-S8 AC1", "AC4"; web `shop-settings.test.tsx` "EP-13-S8 AC1, AC3". AC2, AC3 (the alert) wait for EP-32 (FU-057) |
| S9 | AC1, AC2 | api `set-setting.test.ts` "EP-13-S9 AC1", "AC2"; web `shop-settings.test.tsx` "EP-13-S9 AC1", "EP-13-S9" (sockets dark) |
| S9 | AC3 | web `components/shell/AppShell.test.tsx` "S14 AC3" and `scripts/check-production-bundle.mjs` (no "Dev · pricing") |
| S9 | AC4 | `ValueSlot` is the only part that changes with the flag; the piece cards are untouched |
| S10 | AC2, AC4; AC3 n/a (G18) | api `set-setting.test.ts` "EP-13-S10 AC2", "AC4". AC5 by EP-25: `packages/api/test/edits/apply-edit.test.ts` (rule off), docs/setup/edits.md |
| S11 | Deferred | A2 answered clock hours |
| S12 | Deferred | D7 |
| S13 | AC1 to AC5, staff and karigar channels | web `shop-settings.test.tsx` "EP-13-S13 AC1" to "AC5" and "EP-13-S13: staff and karigar channels"; `AppShell.test.tsx` "EP-13-S13 AC4"; api `set-setting.test.ts` "EP-13-S13: all three staffNotifyChannels / karigarNotifyChannels off" |
| S14 | Delivery, AC3, AC4, AC6 | api `live/settings-changed.test.ts` "EP-13-S14", "AC3", "AC4", "AC6"; `live/catalogue-delivery.test.ts`; shared `live-catalogue.test.ts` |
| S14 | AC1, AC5 (client side) | web `query/event-query-map.test.ts` "EP-13-S14 AC1/AC5"; `shop-settings.test.tsx` "EP-13-S13 AC5, EP-13-S14 AC1". The inbox itself is EP-28 (FU-056) |
| S14 | AC2 | `ValueSlot` reads `readSettings` from the cache, which "Setting changed" refetches; web `shop-settings.test.tsx` "EP-13-S9 AC1" |
| EP-17-S11 | AC5 | web `components/people/customers-screens.test.tsx` "EP-17-S11 AC5" |
