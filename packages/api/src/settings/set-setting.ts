/**
 * Set Setting (EP-06-S8, EP-13-S2 to S10, S14): the owner changes one shop rule. The value is
 * parsed with the key's shared schema; the lead timer is a whole number of at least one hour and
 * at least one notification channel stays on. The shop's settings row is locked and the caller's
 * version must be the stored one, else nothing changes. A value equal to the stored one changes
 * nothing and writes no entry. Otherwise the column(s), the version and who changed it when are
 * updated, one `setting_changed` entry records the key's old and new value, and one
 * `settings.changed` live event is recorded, all in the operation's transaction.
 */
import {
  type contract,
  DomainError,
  SETTING_MESSAGES,
  SETTING_VALUE_SCHEMAS,
  type SettingKey,
  type Settings,
  settingChangeSummary,
} from '@goldsmith/shared';
import { auditChange, changedFields } from '../audit/audit-writer.js';
import { auditNoChange } from '../audit/audited-operation.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import { ApiError, ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { columnsFor, SETTINGS_COLUMNS, type SettingsRow, settingsOf } from './settings-store.js';

function parseValue(key: SettingKey, value: unknown): unknown {
  const parsed = SETTING_VALUE_SCHEMAS[key].safeParse(value);
  if (parsed.success) return parsed.data;
  if (value === undefined) throw new ValidationError('value', 'value is required.');
  throw new ValidationError('value', `value is not valid: ${parsed.error.issues[0]?.message ?? 'invalid value'}`);
}

/** The rules a parsed value must meet beyond its shape. */
function checkRules(key: SettingKey, value: unknown): void {
  if (key === 'leadSlaHours') {
    const hours = value as number;
    if (hours < 1) throw new DomainError(SETTING_MESSAGES.leadTimerMin);
    if (!Number.isInteger(hours)) throw new ValidationError('value', SETTING_MESSAGES.leadTimerWhole);
  }
  if (key === 'notifyChannels' || key === 'staffNotifyChannels' || key === 'karigarNotifyChannels') {
    const channels = value as Settings['notifyChannels'];
    if (!channels.whatsapp && !channels.app && !channels.email) {
      throw new DomainError(key === 'notifyChannels' ? SETTING_MESSAGES.oneChannelOn : SETTING_MESSAGES.oneChannelOnOthers);
    }
  }
}

export const setSetting: Handler<typeof contract.setSetting> = async (tx, ctx, input) => {
  const { key } = input;
  const value = parseValue(key, input.value);
  checkRules(key, value);
  const { rows } = await tx.client.query<SettingsRow & { version: number }>(
    `select ${SETTINGS_COLUMNS}, version from settings where shop_id = $1 for update`,
    [ctx.shop.shopId],
  );
  const row = rows[0];
  if (!row) throw new Error(`Shop ${ctx.shop.shopId} has no settings row`);
  if (input.version !== row.version) throw new ApiError('conflict', SETTING_MESSAGES.staleVersion);
  const before = { [key]: settingsOf(row)[key] };
  const after = { [key]: value };
  if (Object.keys(changedFields(before, after).after ?? {}).length === 0) {
    auditNoChange(tx.client);
    return { ok: true };
  }
  const columns = Object.entries(columnsFor(key, value));
  const updated = await tx.client.query<{ version: number }>(
    `update settings
        set ${columns.map(([column], i) => `${column} = $${i + 4}`).join(', ')},
            version = version + 1, updated_at = $2, updated_by = $3
      where shop_id = $1
      returning version`,
    [ctx.shop.shopId, ctx.at, ctx.by.id, ...columns.map(([, v]) => v)],
  );
  const version = updated.rows[0].version;
  await auditChange(tx, ctx, {
    kind: 'setting_changed',
    entityType: 'setting',
    entityId: key,
    ref: key,
    summary: settingChangeSummary(key, before[key], value),
    before,
    after,
  });
  await emitLiveEvent(tx, ctx.shop, 'settings.changed', { entityId: key, entityVersion: version, at: ctx.at });
  return { ok: true };
};
