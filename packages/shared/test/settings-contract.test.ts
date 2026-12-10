import { describe, expect, it } from 'vitest';
import {
  contract,
  formatSettingValue,
  PLANNED_OPERATIONS,
  SETTING_DEFAULTS,
  SETTING_KEYS,
  SETTING_MESSAGES,
  SETTING_VALUE_SCHEMAS,
  settingChangeSummary,
} from '../src/index.js';

describe('shop settings contract (EP-13)', () => {
  it('S1: the seed defaults live in one place, with the ageing threshold empty (G5)', () => {
    expect(SETTING_DEFAULTS).toEqual({
      pricingEnabled: false,
      leadSlaHours: 8,
      requireEditToken: true,
      notifyChannels: { whatsapp: true, app: true, email: false },
      lateLeadAudience: 'staff_then_owner',
      autoSendWishes: false,
      staffNotifyChannels: { whatsapp: false, app: true, email: false },
      karigarNotifyChannels: { whatsapp: false, app: true, email: false },
      ageingThresholdDays: null,
      metalPoolEnabled: false,
    });
    expect(Object.keys(SETTING_DEFAULTS)).toEqual([...SETTING_KEYS]);
    for (const key of SETTING_KEYS) expect(SETTING_VALUE_SCHEMAS[key].safeParse(SETTING_DEFAULTS[key]).success, key).toBe(true);
  });

  it('S1: no wish send time key (fixed at 9 am) and no tolerance key (BR-13-4)', () => {
    for (const key of ['wishSendTime', 'matchTolerance']) {
      expect(SETTING_KEYS as readonly string[]).not.toContain(key);
      expect(contract.setSetting.input.safeParse({ key, value: '10:30', version: 1 }).success).toBe(false);
    }
  });

  it('S2: Set Setting takes the version the caller read', () => {
    expect(contract.setSetting.input.safeParse({ key: 'leadSlaHours', value: 6, version: 1 }).success).toBe(true);
    expect(contract.setSetting.input.safeParse({ key: 'leadSlaHours', value: 6 }).success).toBe(false);
    expect(contract.setSetting.input.safeParse({ key: 'leadSlaHours', value: 6, version: 0 }).success).toBe(false);
    expect(SETTING_MESSAGES.staleVersion).toBe('This rule was changed a moment ago. Check and save again.');
  });

  it('S4: the lead timer schema takes any number, so 0.5 reaches the api sentence; text is refused', () => {
    for (const v of [6, 0.5, 0, -1, 1.5]) expect(SETTING_VALUE_SCHEMAS.leadSlaHours.safeParse(v).success, String(v)).toBe(true);
    expect(SETTING_VALUE_SCHEMAS.leadSlaHours.safeParse('6').success).toBe(false);
    expect(SETTING_VALUE_SCHEMAS.leadSlaHours.safeParse(Number.POSITIVE_INFINITY).success).toBe(false);
    expect(SETTING_MESSAGES.leadTimerMin).toBe('The lead timer must be at least 1 hour.');
    expect(SETTING_MESSAGES.leadTimerWhole).toBe('The lead timer is a whole number of hours.');
  });

  it('S5 AC4: the late-lead audience is staff_then_owner or owner_only', () => {
    expect(SETTING_VALUE_SCHEMAS.lateLeadAudience.safeParse('owner_only').success).toBe(true);
    expect(SETTING_VALUE_SCHEMAS.lateLeadAudience.safeParse('staff_only').success).toBe(false);
  });

  it('S6 AC4: the one-channel sentence', () => {
    expect(SETTING_MESSAGES.oneChannelOn).toBe('Keep at least one way to reach you switched on.');
    expect(SETTING_MESSAGES.oneChannelOnOthers).toBe('Keep at least one way to reach them switched on.');
  });

  it('S8 AC4: the ageing threshold is a whole number of days above 0, or empty', () => {
    for (const v of [90, 1, null]) expect(SETTING_VALUE_SCHEMAS.ageingThresholdDays.safeParse(v).success, String(v)).toBe(true);
    for (const v of [0, -3, 12.5, '90']) expect(SETTING_VALUE_SCHEMAS.ageingThresholdDays.safeParse(v).success, String(v)).toBe(false);
  });

  it('S3 AC1: the audit summary reads "<key> <before> → <after>"', () => {
    expect(settingChangeSummary('leadSlaHours', 8, 6)).toBe('leadSlaHours 8 → 6');
    expect(settingChangeSummary('ageingThresholdDays', null, 90)).toBe('ageingThresholdDays (empty) → 90');
    expect(settingChangeSummary('pricingEnabled', false, true)).toBe('pricingEnabled false → true');
    expect(settingChangeSummary('lateLeadAudience', 'staff_then_owner', 'owner_only')).toBe(
      'lateLeadAudience staff_then_owner → owner_only',
    );
    expect(formatSettingValue({ whatsapp: true, app: true, email: false })).toBe('whatsapp on · app on · email off');
  });

  it('declares Read Settings and List Setting Changes as contract operations', () => {
    expect(contract.readSettings.kind).toBe('read');
    expect(contract.listSettingChanges.kind).toBe('list');
    expect(contract.readSettings.input.safeParse({}).success).toBe(true);
    expect(PLANNED_OPERATIONS as readonly string[]).not.toContain('readSettings');
  });
});
