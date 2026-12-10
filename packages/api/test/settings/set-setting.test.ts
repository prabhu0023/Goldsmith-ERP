/**
 * Set Setting (EP-13-S2, S4 to S10): owner only for every key (G12), known keys only, the version
 * the caller read, version and updated at / by on an accepted change, and the rules of each key:
 * the lead timer of at least one whole hour, one channel always on, the late-lead audience, the
 * ageing threshold (G5) and the edit-code switch the owner may turn off (G18).
 */
import { SETTING_KEYS, type SettingKey } from '@goldsmith/shared';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { refused, startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';
import {
  karigarSession,
  RULES_REFUSED,
  resetSettings,
  STALE,
  settingsEvents,
  settingsRow,
  settingsVersion,
} from './settings-test-helpers.js';

const OK = { status: 200, body: { ok: true } };
const LEAD_TIMER_MIN = 'The lead timer must be at least 1 hour.';
const ONE_CHANNEL = 'Keep at least one way to reach you switched on.';
const ONE_CHANNEL_OTHERS = 'Keep at least one way to reach them switched on.';

/** A value different from the default for each key. */
const CHANGED: Record<SettingKey, unknown> = {
  pricingEnabled: true,
  leadSlaHours: 6,
  requireEditToken: false,
  notifyChannels: { whatsapp: true, app: true, email: true },
  lateLeadAudience: 'owner_only',
  autoSendWishes: true,
  staffNotifyChannels: { whatsapp: true, app: true, email: false },
  karigarNotifyChannels: { whatsapp: false, app: true, email: true },
  ageingThresholdDays: 90,
  metalPoolEnabled: true,
};

describeDb('Set Setting (EP-13-S2, S4 to S10)', () => {
  let h: UsersHarness;
  let karigar: string;

  beforeAll(async () => {
    h = await startUsersHarness();
    karigar = await karigarSession(h);
  });

  afterAll(async () => {
    await h?.close();
  });

  beforeEach(async () => {
    await resetSettings(h);
  });

  const entries = async () =>
    (
      await h.pool.query<{ id: string; summary: string; before_value: unknown; after_value: unknown; actor_name: string }>(
        `select id, summary, before_value, after_value, actor_name from audit_entries
          where shop_id = $1 and kind = 'setting_changed' order by at, id`,
        [h.shop.shopId],
      )
    ).rows;
  let seenEntries = new Set<string>();
  let seenEvents = 0;
  beforeEach(async () => {
    seenEntries = new Set((await entries()).map((e) => e.id));
    seenEvents = (await settingsEvents(h)).length;
  });
  /** The entries written since the test began, without their ids. */
  const newEntries = async () => (await entries()).filter((e) => !seenEntries.has(e.id)).map(({ id: _id, ...e }) => e);
  const newEvents = async () => (await settingsEvents(h)).slice(seenEvents);

  /** Set as the owner with the stored version. */
  const set = async (key: string, value: unknown) =>
    h.asOwner('setSetting', { key, value, version: await settingsVersion(h) });
  const setAs = async (session: string, key: string, value: unknown) =>
    h.call('setSetting', { key, value, version: await settingsVersion(h) }, { session });

  const nothingChanged = async () => {
    expect(await settingsRow(h)).toMatchObject({ lead_sla_hours: 8, version: 1, updated_at: null, updated_by: null });
    expect(await newEntries()).toEqual([]);
    expect(await newEvents()).toEqual([]);
  };

  it('EP-13-S2 AC1: staff setting the lead timer is refused with forbidden and the sentence; it stays 8', async () => {
    expect(await setAs(h.session, 'leadSlaHours', 6)).toEqual(RULES_REFUSED);
    await nothingChanged();
  });

  it('EP-13-S2 AC2: staff switching auto-send wishes or pricing is refused the same way (G12: owner only)', async () => {
    expect(await setAs(h.session, 'autoSendWishes', true)).toEqual(RULES_REFUSED);
    expect(await setAs(h.session, 'pricingEnabled', true)).toEqual(RULES_REFUSED);
    expect(await settingsRow(h)).toMatchObject({ auto_send_wishes: false, pricing_enabled: false });
    await nothingChanged();
  });

  it.each(SETTING_KEYS)('EP-13-S2 AC3: a karigar setting %s is refused with forbidden', async (key) => {
    expect(await setAs(karigar, key, CHANGED[key])).toEqual(RULES_REFUSED);
    await nothingChanged();
  });

  it('EP-13-S2 AC4: the unknown key matchTolerance is a validation error (there is no tolerance setting)', async () => {
    const res = await set('matchTolerance', 0.05);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation', field: 'key' });
    await nothingChanged();
  });

  it('EP-13-S2 AC5: version 3 while the stored version is 4 is refused with the stale sentence; nothing changes', async () => {
    await h.pool.query('update settings set version = 4 where shop_id = $1', [h.shop.shopId]);
    expect(await h.asOwner('setSetting', { key: 'leadSlaHours', value: 6, version: 3 })).toEqual(STALE);
    expect(await settingsRow(h)).toMatchObject({ lead_sla_hours: 8, version: 4, updated_at: null, updated_by: null });
    expect(await newEntries()).toEqual([]);
    expect(await newEvents()).toEqual([]);
  });

  it('EP-13-S2 AC5: two owner saves from the same read: the second gets the stale sentence', async () => {
    expect(await h.asOwner('setSetting', { key: 'leadSlaHours', value: 6, version: 1 })).toEqual(OK);
    expect(await h.asOwner('setSetting', { key: 'leadSlaHours', value: 5, version: 1 })).toEqual(STALE);
    expect(await settingsRow(h)).toMatchObject({ lead_sla_hours: 6, version: 2 });
  });

  it('EP-13-S2 AC6: an accepted change raises the version by 1 and sets updated at and by from the clock and session', async () => {
    const res = await h.asOwner('setSetting', {
      key: 'leadSlaHours',
      value: 6,
      version: 1,
      updatedBy: h.userId,
      updatedAt: '2020-01-01T00:00:00Z',
    });
    expect(res).toEqual(OK);
    expect(await settingsRow(h)).toMatchObject({ lead_sla_hours: 6, version: 2, updated_at: SERVER_NOW, updated_by: h.ownerId });
  });

  it('EP-13-S4 AC2: a lead timer of 0.5 is refused with the sentence and stays 8', async () => {
    expect(await set('leadSlaHours', 0.5)).toEqual(refused(LEAD_TIMER_MIN));
    await nothingChanged();
  });

  it('EP-13-S4 AC3: 0 or a negative number gets the same sentence; text or 1.5 is a validation error', async () => {
    expect(await set('leadSlaHours', 0)).toEqual(refused(LEAD_TIMER_MIN));
    expect(await set('leadSlaHours', -1)).toEqual(refused(LEAD_TIMER_MIN));
    const text = await set('leadSlaHours', '6');
    expect(text.status).toBe(400);
    expect(text.body).toMatchObject({ code: 'validation', field: 'value' });
    expect(await set('leadSlaHours', 1.5)).toEqual({
      status: 400,
      body: { code: 'validation', field: 'value', message: 'The lead timer is a whole number of hours.' },
    });
    await nothingChanged();
  });

  it('EP-13-S5 AC1: picking "Only me" stores owner_only with the audit summary', async () => {
    expect(await set('lateLeadAudience', 'owner_only')).toEqual(OK);
    expect((await settingsRow(h)).late_lead_audience).toBe('owner_only');
    expect(await newEntries()).toEqual([
      expect.objectContaining({ summary: 'lateLeadAudience staff_then_owner → owner_only', actor_name: 'Sanjay Seth' }),
    ]);
  });

  it('EP-13-S5 AC4: staff_only is a validation error and nothing changes', async () => {
    const res = await set('lateLeadAudience', 'staff_only');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation', field: 'value' });
    await nothingChanged();
  });

  it('EP-13-S6 AC1: switching email on stores it with the whole channel list before and after', async () => {
    expect(await set('notifyChannels', { whatsapp: true, app: true, email: true })).toEqual(OK);
    expect(await settingsRow(h)).toMatchObject({ notify_whatsapp: true, notify_app: true, notify_email: true });
    expect(await newEntries()).toEqual([
      expect.objectContaining({
        summary: 'notifyChannels whatsapp on · app on · email off → whatsapp on · app on · email on',
        before_value: { notifyChannels: { whatsapp: true, app: true, email: false } },
        after_value: { notifyChannels: { whatsapp: true, app: true, email: true } },
      }),
    ]);
  });

  it('EP-13-S6 AC4: all three channels off is refused (one must stay on) and nothing changes', async () => {
    expect(await set('notifyChannels', { whatsapp: false, app: false, email: false })).toEqual(refused(ONE_CHANNEL));
    expect(await settingsRow(h)).toMatchObject({ notify_whatsapp: true, notify_app: true, notify_email: false });
    await nothingChanged();
    // One channel on is enough.
    expect(await set('notifyChannels', { whatsapp: false, app: true, email: false })).toEqual(OK);
  });

  it.each([
    ['staffNotifyChannels', { staff_notify_whatsapp: false, staff_notify_app: true, staff_notify_email: false }],
    ['karigarNotifyChannels', { karigar_notify_whatsapp: false, karigar_notify_app: true, karigar_notify_email: false }],
  ] as const)('EP-13-S13: all three %s off is refused (one must stay on) and nothing changes', async (key, stored) => {
    expect(await set(key, { whatsapp: false, app: false, email: false })).toEqual(refused(ONE_CHANNEL_OTHERS));
    expect(await h.pool.query('select * from settings where shop_id = $1', [h.shop.shopId]).then((r) => r.rows[0])).toMatchObject(stored);
    await nothingChanged();
    expect(await set(key, { whatsapp: true, app: false, email: false })).toEqual(OK);
    expect(await newEntries()).toEqual([
      expect.objectContaining({ summary: `${key} whatsapp off · app on · email off → whatsapp on · app off · email off` }),
    ]);
  });

  it('EP-13-S7 AC1: the owner switches auto-send wishes on, audited "autoSendWishes false → true"', async () => {
    expect(await set('autoSendWishes', true)).toEqual(OK);
    expect((await settingsRow(h)).auto_send_wishes).toBe(true);
    expect(await newEntries()).toEqual([expect.objectContaining({ summary: 'autoSendWishes false → true' })]);
  });

  it('EP-13-S7 AC2: staff tapping auto-send is refused with the sentence and the stored state stays off', async () => {
    expect(await setAs(h.session, 'autoSendWishes', true)).toEqual(RULES_REFUSED);
    expect((await settingsRow(h)).auto_send_wishes).toBe(false);
  });

  it('EP-13-S7 AC3/AC4 n/a: the send time is fixed at 9 am, so wishSendTime is an unknown key', async () => {
    const res = await set('wishSendTime', '10:30');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation', field: 'key' });
    await nothingChanged();
  });

  it('EP-13-S8 AC1: the empty ageing threshold set to 90 is stored and audited "(empty) → 90"; it can be cleared', async () => {
    expect(await set('ageingThresholdDays', 90)).toEqual(OK);
    expect((await settingsRow(h)).ageing_threshold_days).toBe(90);
    expect((await newEntries()).map((e) => e.summary)).toEqual(['ageingThresholdDays (empty) → 90']);
    expect(await set('ageingThresholdDays', null)).toEqual(OK);
    expect((await settingsRow(h)).ageing_threshold_days).toBeNull();
    expect((await newEntries()).map((e) => e.summary).sort()).toEqual([
      'ageingThresholdDays (empty) → 90',
      'ageingThresholdDays 90 → (empty)',
    ]);
  });

  it.each([0, -3, 12.5])('EP-13-S8 AC4: an ageing threshold of %s is a validation error', async (days) => {
    const res = await set('ageingThresholdDays', days);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation', field: 'value' });
    await nothingChanged();
  });

  it('EP-13-S9 AC1: switching pricing on stores true, audited "pricingEnabled false → true" with his name', async () => {
    expect(await set('pricingEnabled', true)).toEqual(OK);
    expect((await settingsRow(h)).pricing_enabled).toBe(true);
    expect(await newEntries()).toEqual([
      expect.objectContaining({ summary: 'pricingEnabled false → true', actor_name: 'Sanjay Seth' }),
    ]);
  });

  it('EP-13-S9 AC2: staff switching pricing is refused with the sentence and it stays false', async () => {
    expect(await setAs(h.session, 'pricingEnabled', true)).toEqual(RULES_REFUSED);
    expect((await settingsRow(h)).pricing_enabled).toBe(false);
  });

  it('EP-13-S10 AC2: the owner may switch the edit code off (G18), audited "requireEditToken true → false"', async () => {
    expect(await set('requireEditToken', false)).toEqual(OK);
    expect((await settingsRow(h)).require_edit_token).toBe(false);
    expect(await newEntries()).toEqual([expect.objectContaining({ summary: 'requireEditToken true → false' })]);
  });

  it('EP-13-S10 AC4: staff setting the edit code rule is refused with the sentence', async () => {
    expect(await setAs(h.session, 'requireEditToken', false)).toEqual(RULES_REFUSED);
    expect((await settingsRow(h)).require_edit_token).toBe(true);
  });

  it.each(SETTING_KEYS)('EP-13-S14: an accepted change of %s records one settings.changed row with the key and new version', async (key) => {
    expect(await set(key, CHANGED[key])).toEqual(OK);
    expect(await newEvents()).toEqual([{ entity_type: 'setting', entity_id: key, entity_version: 2 }]);
  });
});
