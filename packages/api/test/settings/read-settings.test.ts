/**
 * Read Settings (EP-13-S1): one settings row per shop, created with the seed defaults; owner and
 * staff read every key with its version and who changed it last; a karigar is refused; a missing
 * row answers the defaults and logs the failure; the shop's one location is named.
 */
import { readdir, readFile } from 'node:fs/promises';
import { contract, SETTING_DEFAULTS } from '@goldsmith/shared';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { describeDb, newShop } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';
import { karigarSession, resetSettings, settingsRow, settingsVersion } from './settings-test-helpers.js';

const FRESH = {
  ok: true,
  settings: SETTING_DEFAULTS,
  leadSlaCounting: 'clock_hours',
  version: 1,
  updatedAt: null,
  updatedBy: null,
  location: { name: 'Main shop' },
};

describeDb('Read Settings (EP-13-S1)', () => {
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

  const read = (session: string) => h.call('readSettings', {}, { session });

  it('EP-13-S1 AC1: a new shop has exactly one settings row with the seed defaults and version 1', async () => {
    const shop = await newShop(h.pool, 'Fresh settings shop', { metalPool: false });
    const { rows } = await h.pool.query(
      `select pricing_enabled, lead_sla_hours, require_edit_token, notify_whatsapp, notify_app, notify_email,
              late_lead_audience, auto_send_wishes, ageing_threshold_days, lead_sla_counting, version,
              updated_at, updated_by
         from settings where shop_id = $1`,
      [shop.shopId],
    );
    expect(rows).toEqual([
      {
        pricing_enabled: false,
        lead_sla_hours: 8,
        require_edit_token: true,
        notify_whatsapp: true,
        notify_app: true,
        notify_email: false,
        late_lead_audience: 'staff_then_owner',
        auto_send_wishes: false,
        ageing_threshold_days: null,
        lead_sla_counting: 'clock_hours',
        version: 1,
        updated_at: null,
        updated_by: null,
      },
    ]);
    expect(await read(h.owner)).toEqual({ status: 200, body: FRESH });
  });

  it('EP-13-S1 AC2: a second row for the shop is refused and nothing in the api creates or resets one', async () => {
    expect((await h.asOwner('setSetting', { key: 'leadSlaHours', value: 6, version: 1 })).status).toBe(200);
    await expect(h.pool.query('insert into settings (shop_id) values ($1)', [h.shop.shopId])).rejects.toMatchObject({
      code: '23505',
      constraint: 'settings_shop_id_key',
    });
    const count = await h.pool.query('select count(*)::int as n from settings where shop_id = $1', [h.shop.shopId]);
    expect(count.rows[0].n).toBe(1);
    expect((await settingsRow(h)).lead_sla_hours).toBe(6);
    // Only the create_shop_defaults() trigger (migration 0010) inserts a settings row.
    const dir = new URL('../../src/', import.meta.url);
    const files = (await readdir(dir, { recursive: true })).filter((f) => f.endsWith('.ts'));
    for (const file of files) {
      const text = await readFile(new URL(file, dir), 'utf8');
      expect(/insert\s+into\s+settings\b/i.test(text), file).toBe(false);
    }
  });

  it('EP-13-S1 AC3: owner and staff get every key plus version, updated at and updated by', async () => {
    expect(await read(h.session)).toEqual({ status: 200, body: FRESH });
    expect((await h.asOwner('setSetting', { key: 'ageingThresholdDays', value: 90, version: 1 })).status).toBe(200);
    const expected = {
      ...FRESH,
      settings: { ...SETTING_DEFAULTS, ageingThresholdDays: 90 },
      version: 2,
      updatedAt: SERVER_NOW.toISOString(),
      updatedBy: 'Sanjay Seth',
    };
    expect(await read(h.owner)).toEqual({ status: 200, body: expected });
    expect(await read(h.session)).toEqual({ status: 200, body: expected });
    expect(Object.keys((expected as { settings: object }).settings).sort()).toEqual(
      [
        'ageingThresholdDays',
        'autoSendWishes',
        'karigarNotifyChannels',
        'lateLeadAudience',
        'leadSlaHours',
        'metalPoolEnabled',
        'notifyChannels',
        'pricingEnabled',
        'requireEditToken',
        'staffNotifyChannels',
      ],
    );
  });

  it('EP-13-S1 AC4: a karigar is refused with forbidden and gets no values', async () => {
    const res = await read(karigar);
    expect(res).toEqual({
      status: 403,
      body: { code: 'forbidden', message: 'Only the owner and staff can read the shop rules.' },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/leadSlaHours|pricingEnabled/);
  });

  it('EP-13-S1 AC5: a missing row answers the seed defaults (not everything off) and logs the failure', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await h.pool.query('delete from settings where shop_id = $1', [h.shop.shopId]);
    try {
      expect(await read(h.owner)).toEqual({ status: 200, body: { ...FRESH, version: 0 } });
      expect(spy).toHaveBeenCalledWith(`[api] settings row missing for shop ${h.shop.shopId}; using defaults`);
    } finally {
      spy.mockRestore();
      await h.pool.query('insert into settings (shop_id) values ($1)', [h.shop.shopId]);
    }
    expect(await settingsVersion(h)).toBe(1);
  });

  it('EP-13-S1 AC6: the one location "Main shop" is named; no operation adds, renames or removes a location (D7)', async () => {
    const res = await read(h.owner);
    expect(res.body.location).toEqual({ name: 'Main shop' });
    expect(Object.keys(contract).filter((op) => /location|branch/i.test(op) && op !== 'readGoldLocations')).toEqual([]);
  });

  it('EP-13-S1 rule: the row is the session shop\'s; a shopId in the body is ignored', async () => {
    const other = await newShop(h.pool, 'Other settings shop');
    await h.pool.query('update settings set lead_sla_hours = 3 where shop_id = $1', [other.shopId]);
    const res = await h.call('readSettings', { shopId: other.shopId }, { session: h.owner });
    expect(res.status).toBe(200);
    expect((res.body.settings as { leadSlaHours: number }).leadSlaHours).toBe(8);
  });
});
