/**
 * Shared set-up for the shop settings tests (EP-13): reset the shop's row to the seed defaults at
 * version 1, read it back, and sessions for the staff and karigar callers.
 */
import type { Harness } from '../support/api-harness.js';
import { newSession, newUser } from '../support/api-harness.js';

/** The seed defaults (migration 0010, EP-11 channels, ageing threshold empty) at version 1, never changed. */
export const RESET_SETTINGS = `pricing_enabled = false, lead_sla_hours = 8, require_edit_token = true,
  notify_whatsapp = true, notify_app = true, notify_email = false, late_lead_audience = 'staff_then_owner',
  auto_send_wishes = false, staff_notify_whatsapp = false, staff_notify_app = true, staff_notify_email = false,
  karigar_notify_whatsapp = false, karigar_notify_app = true, karigar_notify_email = false, ageing_threshold_days = null, metal_pool_enabled = false, version = 1, updated_at = null, updated_by = null`;

export const RULES_REFUSED = {
  status: 403,
  body: { code: 'forbidden', message: 'Only the owner can change the shop rules.' },
};

export const STALE = {
  status: 409,
  body: { code: 'conflict', message: 'This rule was changed a moment ago. Check and save again.' },
};

export async function resetSettings(h: Harness): Promise<void> {
  await h.pool.query(`update settings set ${RESET_SETTINGS} where shop_id = $1`, [h.shop.shopId]);
}

export interface SettingsRowView {
  pricing_enabled: boolean;
  lead_sla_hours: number;
  require_edit_token: boolean;
  notify_whatsapp: boolean;
  notify_app: boolean;
  notify_email: boolean;
  late_lead_audience: string;
  auto_send_wishes: boolean;
  ageing_threshold_days: number | null;
  version: number;
  updated_at: Date | null;
  updated_by: string | null;
}

export async function settingsRow(h: Harness): Promise<SettingsRowView> {
  const { rows } = await h.pool.query<SettingsRowView>(
    `select pricing_enabled, lead_sla_hours, require_edit_token, notify_whatsapp, notify_app, notify_email,
            late_lead_audience, auto_send_wishes, ageing_threshold_days, version, updated_at, updated_by
       from settings where shop_id = $1`,
    [h.shop.shopId],
  );
  return rows[0];
}

export const settingsVersion = async (h: Harness): Promise<number> => (await settingsRow(h)).version;

/** A session for a new active karigar user (Vijay Kumar by default). */
export async function karigarSession(h: Harness, name = 'Vijay Kumar'): Promise<string> {
  return newSession(h.pool, h.shop, await newUser(h.pool, h.shop, { name, role: 'karigar' }));
}

/** The settings.changed outbox rows of the shop, oldest first. */
export async function settingsEvents(h: Harness): Promise<Array<{ entity_type: string; entity_id: string; entity_version: number }>> {
  const { rows } = await h.pool.query<{ entity_type: string; entity_id: string; entity_version: number }>(
    `select entity_type, entity_id, entity_version from outbox_events
      where shop_id = $1 and topic = 'settings.changed' order by insert_order`,
    [h.shop.shopId],
  );
  return rows;
}
