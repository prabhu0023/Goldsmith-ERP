/**
 * Shop settings (EP-06-S8, EP-11, EP-13). The keys (EP-11 adds the staff and karigar notice
 * channels, EP-13 the ageing threshold), the shape of each value and the seed defaults are
 * declared once here; the api parses `value` with the key's schema. Read Settings answers
 * owner and staff; Set Setting (owner only) takes the version the caller read; List Setting
 * Changes is the owner's history of accepted changes, read from the audit log.
 */
import { z } from 'zod';
import { LEAD_SLA_COUNTINGS, type LeadSlaCounting } from '../domain/job-timers.js';
import type { Settings } from '../types/jewellery.js';
import { okResult, pageInput, pageResult } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';

export const SETTING_KEYS = [
  'pricingEnabled',
  'leadSlaHours',
  'requireEditToken',
  'notifyChannels',
  'lateLeadAudience',
  'autoSendWishes',
  'staffNotifyChannels',
  'karigarNotifyChannels',
  'ageingThresholdDays',
  'metalPoolEnabled',
] as const satisfies readonly (keyof Settings)[];

export type SettingKey = (typeof SETTING_KEYS)[number];

/** The largest value the settings table's integer column holds. */
const MAX_INT = 2_147_483_647;

const channels = z.object({ whatsapp: z.boolean(), app: z.boolean(), email: z.boolean() });

const lateLeadAudience = z.enum(['staff_then_owner', 'owner_only']);

export const SETTING_VALUE_SCHEMAS = {
  pricingEnabled: z.boolean(),
  // Any number parses, so a value below 1 (0.5) gets the lead timer sentence from the api.
  leadSlaHours: z.number().finite().max(MAX_INT),
  requireEditToken: z.boolean(),
  notifyChannels: channels,
  lateLeadAudience,
  autoSendWishes: z.boolean(),
  staffNotifyChannels: channels,
  karigarNotifyChannels: channels,
  // G5: one whole number of days for all pieces, or empty (null).
  ageingThresholdDays: z.number().int().min(1).max(MAX_INT).nullable(),
  metalPoolEnabled: z.boolean(),
} as const satisfies { [K in SettingKey]: z.ZodType<Settings[K]> };

/** The seed defaults every new shop starts with (migrations 0010 and EP-11 notifications; ageing threshold empty, G5; metal pool off). */
export const SETTING_DEFAULTS: Settings = {
  pricingEnabled: false,
  leadSlaHours: 8,
  requireEditToken: true,
  notifyChannels: { whatsapp: true, app: true, email: false },
  lateLeadAudience: 'staff_then_owner',
  autoSendWishes: false,
  staffNotifyChannels: { whatsapp: false, app: true, email: false },
  karigarNotifyChannels: { whatsapp: false, app: true, email: false },
  ageingThresholdDays: null,
  // The metal pool is switched off until the owner turns it on (migration 20261209T1158).
  metalPoolEnabled: false,
};

/** How the lead timer counts when the settings row cannot be read (A2: clock hours). */
export const DEFAULT_LEAD_SLA_COUNTING: LeadSlaCounting = 'clock_hours';

export const SETTING_MESSAGES = {
  leadTimerMin: 'The lead timer must be at least 1 hour.',
  leadTimerWhole: 'The lead timer is a whole number of hours.',
  oneChannelOn: 'Keep at least one way to reach you switched on.',
  /** Staff and karigar channels (EP-11 keys): the same rule as the owner's own, decided 2026-12-02. */
  oneChannelOnOthers: 'Keep at least one way to reach them switched on.',
  staleVersion: 'This rule was changed a moment ago. Check and save again.',
} as const;

/** A setting value as the history shows it: "(empty)" for null, "whatsapp on · app on · email off" for channels. */
export function formatSettingValue(value: unknown): string {
  if (value === null || value === undefined) return '(empty)';
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .map(([channel, on]) => `${channel} ${on ? 'on' : 'off'}`)
      .join(' · ');
  }
  return String(value);
}

/** The audit summary of a change: "leadSlaHours 8 → 6", "ageingThresholdDays (empty) → 90". */
export function settingChangeSummary(key: SettingKey, before: unknown, after: unknown): string {
  return `${key} ${formatSettingValue(before)} → ${formatSettingValue(after)}`;
}

const settingValue = z.union([z.boolean(), z.number(), lateLeadAudience, channels, z.null()]);

const settingChangeItem = z.object({
  /** The audit entry's id. */
  id: z.string(),
  at: z.string(),
  /** The same time in Asia/Kolkata (formatShopTime), e.g. "2026-11-21T15:30:00.000+05:30". */
  atLocal: z.string(),
  key: z.enum(SETTING_KEYS),
  before: settingValue,
  after: settingValue,
  actorName: z.string(),
  summary: z.string().nullable(),
});

export const settingsOperations = {
  readSettings: defineOperation({
    name: 'readSettings',
    kind: 'read',
    input: z.object({}),
    result: z.object({
      ok: z.literal(true),
      settings: z.object(SETTING_VALUE_SCHEMAS),
      leadSlaCounting: z.enum(LEAD_SLA_COUNTINGS),
      /** The row version to send back with Set Setting; 0 when the row could not be read. */
      version: z.number().int().min(0),
      updatedAt: z.string().nullable(),
      /** The name of the person who changed a rule last. */
      updatedBy: z.string().nullable(),
      /** The shop's one location (D7). */
      location: z.object({ name: z.string() }),
    }),
    errors: ERROR_CODES,
  }),
  setSetting: defineOperation({
    name: 'setSetting',
    kind: 'command',
    input: z.object({
      key: z.enum(SETTING_KEYS),
      value: z.unknown(),
      /** The version the caller read (Read Settings). */
      version: z.number().int().min(1),
    }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  listSettingChanges: defineOperation({
    name: 'listSettingChanges',
    kind: 'list',
    input: z.object({ ...pageInput }),
    result: pageResult(settingChangeItem),
    errors: ERROR_CODES,
  }),
} as const;
