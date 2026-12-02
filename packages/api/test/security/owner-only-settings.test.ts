/**
 * Owner-only settings on the server (EP-39-S11, G12 plan default: every setting is owner-only).
 * For every key of SETTING_KEYS, a valid value built from the key's own schema is sent as Staff
 * (Rajesh Verma) and as Karigar (Lakshmi Devi): each is refused `forbidden`, the stored settings
 * row is unchanged and no `setting_changed` entry is written (AC1, AC2, AC3). The values come from
 * SETTING_VALUE_SCHEMAS, so a key added there is covered without changing this test (AC5).
 * The owner turning pricing on is audited with before and after (AC4).
 */
import { SETTING_KEYS, SETTING_VALUE_SCHEMAS } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import { describeDb } from '../db/db-test-helpers.js';
import { newSession, newUser } from '../support/api-harness.js';
import { startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';

const FORBIDDEN = { status: 403, body: { code: 'forbidden', message: 'Only the owner can change the shop rules.' } };

/** A valid value for `schema`, unlike the shop defaults where it can be. */
function sampleValue(schema: z.ZodType): unknown {
  if (schema instanceof z.ZodNullable) return sampleValue(schema.unwrap() as z.ZodType);
  if (schema instanceof z.ZodBoolean) return true;
  if (schema instanceof z.ZodNumber) return 6;
  if (schema instanceof z.ZodEnum) return schema.options.at(-1);
  if (schema instanceof z.ZodObject) {
    return Object.fromEntries(Object.entries(schema.shape as Record<string, z.ZodType>).map(([k, s]) => [k, sampleValue(s)]));
  }
  throw new Error(`No sample value for this setting schema: add one to sampleValue`);
}

describeDb('owner-only settings on the server (EP-39-S11)', () => {
  let h: UsersHarness;
  const sessions: Record<'staff' | 'karigar', string> = { staff: '', karigar: '' };

  beforeAll(async () => {
    h = await startUsersHarness();
    sessions.staff = h.session;
    sessions.karigar = await newSession(h.pool, h.shop, await newUser(h.pool, h.shop, { name: 'Lakshmi Devi', role: 'karigar' }));
  });
  afterAll(async () => {
    await h?.close();
  });

  const settingsRow = async () =>
    (await h.pool.query('select * from settings where shop_id = $1', [h.shop.shopId])).rows[0] as Record<string, unknown>;
  const settingsVersion = async () => Number((await settingsRow()).version);
  const settingEntries = async () =>
    (
      await h.pool.query<{ entity_id: string; actor_role: string; before_value: unknown; after_value: unknown }>(
        `select entity_id, actor_role, before_value, after_value from audit_entries
          where shop_id = $1 and kind = 'setting_changed' order by at, id`,
        [h.shop.shopId],
      )
    ).rows;

  it('every setting key has a valid sample value', () => {
    for (const key of SETTING_KEYS) {
      expect(SETTING_VALUE_SCHEMAS[key].safeParse(sampleValue(SETTING_VALUE_SCHEMAS[key])).success, key).toBe(true);
    }
  });

  it.each(SETTING_KEYS.flatMap((key) => (['staff', 'karigar'] as const).map((role) => [key, role] as const)))(
    'AC1-AC3, AC5: %s set as %s is refused, unchanged and not audited',
    async (key, role) => {
      const before = await settingsRow();
      const value = sampleValue(SETTING_VALUE_SCHEMAS[key]);
      expect(await h.call('setSetting', { key, value, version: await settingsVersion() }, { session: sessions[role] })).toEqual(FORBIDDEN);
      expect(await settingsRow()).toEqual(before);
      expect(await settingEntries()).toEqual([]);
    },
  );

  it('AC4: the owner turning pricing on writes one entry with before and after', async () => {
    await h.pool.query('update settings set pricing_enabled = false where shop_id = $1', [h.shop.shopId]);
    expect(await h.asOwner('setSetting', { key: 'pricingEnabled', value: true, version: await settingsVersion() })).toEqual({ status: 200, body: { ok: true } });
    expect(await settingEntries()).toEqual([
      {
        entity_id: 'pricingEnabled',
        actor_role: 'owner',
        before_value: { pricingEnabled: false },
        after_value: { pricingEnabled: true },
      },
    ]);
  });
});
