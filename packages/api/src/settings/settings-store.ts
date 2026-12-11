/**
 * The shop's settings row (EP-13-S1). Every reader (Read Settings, the lead SLA job, the wishes
 * job) goes through readShopSettings, so all of them see the same stored values. A missing row
 * answers the shared seed defaults with version 0 and logs the failure, never "everything off"
 * (S1 AC5). The row is the session's shop's, never one a request names.
 */
import {
  DEFAULT_LEAD_SLA_COUNTING,
  type LeadSlaCounting,
  SETTING_DEFAULTS,
  type SettingKey,
  type Settings,
} from '@goldsmith/shared';
import type pg from 'pg';
import type { ShopContext } from '../db/shop-context.js';

type Queryable = pg.Pool | pg.PoolClient;

export interface SettingsRow {
  pricing_enabled: boolean;
  lead_sla_hours: number;
  require_edit_token: boolean;
  notify_whatsapp: boolean;
  notify_app: boolean;
  notify_email: boolean;
  late_lead_audience: Settings['lateLeadAudience'];
  auto_send_wishes: boolean;
  staff_notify_whatsapp: boolean;
  staff_notify_app: boolean;
  staff_notify_email: boolean;
  karigar_notify_whatsapp: boolean;
  karigar_notify_app: boolean;
  karigar_notify_email: boolean;
  ageing_threshold_days: number | null;
  metal_pool_enabled: boolean;
}

export const SETTINGS_COLUMNS = `pricing_enabled, lead_sla_hours, require_edit_token, notify_whatsapp, notify_app,
  notify_email, late_lead_audience, auto_send_wishes, staff_notify_whatsapp, staff_notify_app, staff_notify_email,
  karigar_notify_whatsapp, karigar_notify_app, karigar_notify_email, ageing_threshold_days, metal_pool_enabled`;

export function settingsOf(row: SettingsRow): Settings {
  return {
    pricingEnabled: row.pricing_enabled,
    leadSlaHours: row.lead_sla_hours,
    requireEditToken: row.require_edit_token,
    notifyChannels: { whatsapp: row.notify_whatsapp, app: row.notify_app, email: row.notify_email },
    lateLeadAudience: row.late_lead_audience,
    autoSendWishes: row.auto_send_wishes,
    staffNotifyChannels: { whatsapp: row.staff_notify_whatsapp, app: row.staff_notify_app, email: row.staff_notify_email },
    karigarNotifyChannels: {
      whatsapp: row.karigar_notify_whatsapp,
      app: row.karigar_notify_app,
      email: row.karigar_notify_email,
    },
    ageingThresholdDays: row.ageing_threshold_days,
    metalPoolEnabled: row.metal_pool_enabled,
  };
}

/** The columns a key's value is stored in. */
export function columnsFor(key: SettingKey, value: unknown): Partial<SettingsRow> {
  switch (key) {
    case 'pricingEnabled':
      return { pricing_enabled: value as boolean };
    case 'leadSlaHours':
      return { lead_sla_hours: value as number };
    case 'requireEditToken':
      return { require_edit_token: value as boolean };
    case 'notifyChannels': {
      const channels = value as Settings['notifyChannels'];
      return { notify_whatsapp: channels.whatsapp, notify_app: channels.app, notify_email: channels.email };
    }
    case 'lateLeadAudience':
      return { late_lead_audience: value as Settings['lateLeadAudience'] };
    case 'autoSendWishes':
      return { auto_send_wishes: value as boolean };
    case 'staffNotifyChannels': {
      const channels = value as Settings['staffNotifyChannels'];
      return { staff_notify_whatsapp: channels.whatsapp, staff_notify_app: channels.app, staff_notify_email: channels.email };
    }
    case 'karigarNotifyChannels': {
      const channels = value as Settings['karigarNotifyChannels'];
      return { karigar_notify_whatsapp: channels.whatsapp, karigar_notify_app: channels.app, karigar_notify_email: channels.email };
    }
    case 'ageingThresholdDays':
      return { ageing_threshold_days: value as number | null };
    case 'metalPoolEnabled':
      return { metal_pool_enabled: value as boolean };
  }
}

export interface ShopSettings {
  settings: Settings;
  leadSlaCounting: LeadSlaCounting;
  /** 0 when the row is missing. */
  version: number;
  updatedAt: Date | null;
  /** The name of the person who changed a rule last. */
  updatedBy: string | null;
}

/** The shop's settings, or the seed defaults (version 0) when its row is missing. */
export async function readShopSettings(client: Queryable, shop: ShopContext): Promise<ShopSettings> {
  const { rows } = await client.query<
    SettingsRow & { lead_sla_counting: LeadSlaCounting; version: number; updated_at: Date | null; updated_by: string | null }
  >(
    `select ${SETTINGS_COLUMNS}, s.lead_sla_counting, s.version, s.updated_at, u.name as updated_by
       from settings s left join users u on u.id = s.updated_by
      where s.shop_id = $1`,
    [shop.shopId],
  );
  const row = rows[0];
  if (!row) {
    console.error(`[api] settings row missing for shop ${shop.shopId}; using defaults`);
    return {
      settings: structuredClone(SETTING_DEFAULTS),
      leadSlaCounting: DEFAULT_LEAD_SLA_COUNTING,
      version: 0,
      updatedAt: null,
      updatedBy: null,
    };
  }
  return {
    settings: settingsOf(row),
    leadSlaCounting: row.lead_sla_counting,
    version: row.version,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  };
}

/**
 * Whether the shop's metal pool is in use (`metalPoolEnabled`). Read inside the operation's
 * transaction by every pool posting, so a job, a cancel or a scrap and the setting agree.
 */
export async function isMetalPoolEnabled(client: Queryable, shop: ShopContext): Promise<boolean> {
  return (await readShopSettings(client, shop)).settings.metalPoolEnabled;
}
