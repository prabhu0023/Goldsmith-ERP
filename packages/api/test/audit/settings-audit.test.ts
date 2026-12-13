/**
 * Set Setting is audited (EP-06-S8 AC1-AC4, S3 AC3; EP-13-S3): one `setting_changed` entry per
 * change with the key's old and new value and the summary "<key> <before> → <after>", in the
 * change's transaction; none for a refused value or a value equal to the stored one.
 */
import { randomUUID } from 'node:crypto';
import { SETTING_KEYS, type SettingKey } from '@goldsmith/shared';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { INTERNAL_MESSAGE } from '../../src/pipeline/api-errors.js';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { refused, startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';

interface EntryRow {
  id: string;
  actor_name: string;
  actor_role: string;
  kind: string;
  entity_type: string;
  entity_id: string;
  reference: string | null;
  summary: string;
  before_value: unknown;
  after_value: unknown;
}

/** The prototype defaults every new shop starts with (migration 0010), at version 1. */
const DEFAULTS = `pricing_enabled = false, lead_sla_hours = 8, require_edit_token = true, notify_whatsapp = true,
  notify_app = true, notify_email = false, late_lead_audience = 'staff_then_owner', auto_send_wishes = false,
  staff_notify_whatsapp = false, staff_notify_app = true, staff_notify_email = false,
  karigar_notify_whatsapp = false, karigar_notify_app = true, karigar_notify_email = false,
  ageing_threshold_days = null, metal_pool_enabled = false, version = 1, updated_at = null, updated_by = null`;

/** A value different from the default for each key. */
const CHANGED: Record<SettingKey, unknown> = {
  pricingEnabled: true,
  leadSlaHours: 6,
  requireEditToken: false,
  notifyChannels: { whatsapp: true, app: true, email: true },
  lateLeadAudience: 'owner_only',
  autoSendWishes: true,
  // EP-11-S9: the owner sets staff and karigar channels per role.
  staffNotifyChannels: { whatsapp: true, app: true, email: false },
  karigarNotifyChannels: { whatsapp: false, app: true, email: true },
  ageingThresholdDays: 90,
  metalPoolEnabled: true,
};

describeDb('setSetting is audited (EP-06-S8)', () => {
  let h: UsersHarness;
  let seen: Set<string>;

  beforeAll(async () => {
    h = await startUsersHarness();
  });

  afterAll(async () => {
    await h?.close();
  });

  const allEntries = async (): Promise<EntryRow[]> =>
    (
      await h.pool.query<EntryRow>(
        `select id, actor_name, actor_role, kind, entity_type, entity_id, reference, summary, before_value, after_value
           from audit_entries where shop_id = $1 order by at, id`,
        [h.shop.shopId],
      )
    ).rows;
  /** The entries written since the test began. */
  const newEntries = async () => (await allEntries()).filter((e) => !seen.has(e.id));
  const version = async () =>
    (await h.pool.query<{ version: number }>('select version from settings where shop_id = $1', [h.shop.shopId])).rows[0].version;

  const set = async (key: string, value: unknown) => h.asOwner('setSetting', { key, value, version: await version() });

  beforeEach(async () => {
    await h.pool.query(`update settings set ${DEFAULTS} where shop_id = $1`, [h.shop.shopId]);
    seen = new Set((await allEntries()).map((e) => e.id));
  });

  it('AC1: turning pricing on writes one entry, owner as actor, false before and true after', async () => {
    expect(await set('pricingEnabled', true)).toEqual({ status: 200, body: { ok: true } });
    expect(await newEntries()).toEqual([
      {
        id: expect.any(String),
        actor_name: 'Sanjay Seth',
        actor_role: 'owner',
        kind: 'setting_changed',
        entity_type: 'setting',
        entity_id: 'pricingEnabled',
        reference: 'pricingEnabled',
        summary: 'pricingEnabled false → true',
        before_value: { pricingEnabled: false },
        after_value: { pricingEnabled: true },
      },
    ]);
    const { rows } = await h.pool.query('select pricing_enabled from settings where shop_id = $1', [h.shop.shopId]);
    expect(rows[0].pricing_enabled).toBe(true);
  });

  it('AC2: the lead timer 4 h -> 6 h records 4 before and 6 after', async () => {
    await h.pool.query('update settings set lead_sla_hours = 4 where shop_id = $1', [h.shop.shopId]);
    expect((await set('leadSlaHours', 6)).status).toBe(200);
    expect(await newEntries()).toEqual([
      expect.objectContaining({ before_value: { leadSlaHours: 4 }, after_value: { leadSlaHours: 6 } }),
    ]);
  });

  it('AC3: a lead timer of 0 is refused with the sentence and writes nothing', async () => {
    expect(await set('leadSlaHours', 0)).toEqual(refused('The lead timer must be at least 1 hour.'));
    expect(await newEntries()).toEqual([]);
    const { rows } = await h.pool.query('select lead_sla_hours from settings where shop_id = $1', [h.shop.shopId]);
    expect(rows[0].lead_sla_hours).toBe(8);
  });

  it.each(SETTING_KEYS)('AC4: changing %s writes exactly one setting_changed entry', async (key) => {
    expect(await set(key, CHANGED[key])).toEqual({ status: 200, body: { ok: true } });
    const entries = await newEntries();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      kind: 'setting_changed',
      entity_type: 'setting',
      entity_id: key,
      after_value: { [key]: CHANGED[key] },
    });
  });

  it('S3 AC3: turning on email alerts stores the whole channel list before and after', async () => {
    expect((await set('notifyChannels', { whatsapp: true, app: true, email: true })).status).toBe(200);
    expect(await newEntries()).toEqual([
      expect.objectContaining({
        before_value: { notifyChannels: { whatsapp: true, app: true, email: false } },
        after_value: { notifyChannels: { whatsapp: true, app: true, email: true } },
      }),
    ]);
    const { rows } = await h.pool.query('select notify_whatsapp, notify_app, notify_email from settings where shop_id = $1', [
      h.shop.shopId,
    ]);
    expect(rows[0]).toEqual({ notify_whatsapp: true, notify_app: true, notify_email: true });
  });

  it('the value already stored answers ok and writes no entry', async () => {
    expect(await set('leadSlaHours', 8)).toEqual({ status: 200, body: { ok: true } });
    expect(await set('notifyChannels', { whatsapp: true, app: true, email: false })).toEqual({
      status: 200,
      body: { ok: true },
    });
    expect(await newEntries()).toEqual([]);
  });

  it('a value of the wrong shape is refused as validation on field value, with no entry', async () => {
    const res = await set('pricingEnabled', 'yes');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation', field: 'value' });
    expect((await set('lateLeadAudience', 'everyone')).status).toBe(400);
    expect((await set('leadSlaHours', 1.5)).status).toBe(400);
    expect(await newEntries()).toEqual([]);
  });

  it('staff may not change a rule', async () => {
    expect(await h.call('setSetting', { key: 'pricingEnabled', value: true, version: 1 }, { session: h.session })).toEqual({
      status: 403,
      body: { code: 'forbidden', message: 'Only the owner can change the shop rules.' },
    });
    expect(await newEntries()).toEqual([]);
  });

  it('EP-13-S3 AC1: the lead timer 8 -> 6 writes one entry: ref leadSlaHours, 8 before, 6 after, Sanjay Seth, server time, "leadSlaHours 8 → 6"', async () => {
    expect((await set('leadSlaHours', 6)).status).toBe(200);
    const { rows } = await h.pool.query(
      `select kind, reference, before_value, after_value, actor_name, at, summary from audit_entries
        where shop_id = $1 and kind = 'setting_changed' and not (id = any($2::uuid[]))`,
      [h.shop.shopId, [...seen]],
    );
    expect(rows).toEqual([
      {
        kind: 'setting_changed',
        reference: 'leadSlaHours',
        before_value: { leadSlaHours: 8 },
        after_value: { leadSlaHours: 6 },
        actor_name: 'Sanjay Seth',
        at: SERVER_NOW,
        summary: 'leadSlaHours 8 → 6',
      },
    ]);
  });

  it('EP-13-S3 AC2: switching pricing on is audited the same way, with no exception for the pricing key', async () => {
    expect((await set('pricingEnabled', true)).status).toBe(200);
    expect(await newEntries()).toEqual([
      expect.objectContaining({
        entity_id: 'pricingEnabled',
        reference: 'pricingEnabled',
        summary: 'pricingEnabled false → true',
        before_value: { pricingEnabled: false },
        after_value: { pricingEnabled: true },
      }),
    ]);
  });

  it('EP-13-S3 AC3: when the audit insert fails the setting is not changed either (and no live event is left)', async () => {
    const outbox = async () =>
      Number(
        (await h.pool.query(`select count(*) from outbox_events where shop_id = $1 and topic = 'settings.changed'`, [h.shop.shopId]))
          .rows[0].count,
      );
    const eventsBefore = await outbox();
    const suffix = randomUUID().replaceAll('-', '');
    const fn = `audit_refuse_${suffix}`;
    await h.pool.query(
      `create function ${fn}() returns trigger language plpgsql as $$
       begin
         if new.shop_id = '${h.shop.shopId}' then raise exception 'audit insert refused by the test'; end if;
         return new;
       end $$`,
    );
    try {
      await h.pool.query(`create trigger ${fn} before insert on audit_entries for each row execute function ${fn}()`);
      expect(await set('leadSlaHours', 6)).toEqual({ status: 500, body: { code: 'internal', message: INTERNAL_MESSAGE } });
    } finally {
      await h.pool.query(`drop trigger if exists ${fn} on audit_entries`);
      await h.pool.query(`drop function if exists ${fn}()`);
    }
    const { rows } = await h.pool.query('select lead_sla_hours, version from settings where shop_id = $1', [h.shop.shopId]);
    expect(rows[0]).toEqual({ lead_sla_hours: 8, version: 1 });
    expect(await newEntries()).toEqual([]);
    expect(await outbox()).toBe(eventsBefore);
  });

  it('EP-13-S3 AC5: a save equal to the stored value writes no entry and keeps the version', async () => {
    expect(await set('leadSlaHours', 8)).toEqual({ status: 200, body: { ok: true } });
    expect(await set('ageingThresholdDays', null)).toEqual({ status: 200, body: { ok: true } });
    expect(await newEntries()).toEqual([]);
    expect(await version()).toBe(1);
  });
});
