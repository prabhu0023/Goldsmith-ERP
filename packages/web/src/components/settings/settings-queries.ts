import type { OperationResult, SettingKey } from '@goldsmith/shared';
import { type ActionResult, defineAction } from '../../query/action-controller';
import { defineQuery } from '../../query/query-client';

/** The shop rules as Read Settings answers them (EP-13-S1). */
export type SettingsRead = OperationResult<'readSettings'>;
/** One accepted change in the history (EP-13-S3 AC4). */
export type SettingChange = OperationResult<'listSettingChanges'>['items'][number];

/** The shop rules, read once per cache and refetched on "Setting changed" (EP-13-S14). */
export const settingsQuery = defineQuery({ op: 'readSettings', input: {} });

/** One rule changed by the owner (the wishes queue's consent line follows auto-send). A refusal or a stale version refetches nothing but the rules. */
export const setSettingAction = defineAction({
  op: 'setSetting',
  affects: () => [{ op: 'readSettings' }, { op: 'listSettingChanges' }, { op: 'listWishesQueue' }],
});

/** The text in a field after its save: kept only when the save may not have reached the server, else back to the stored value. */
export const draftAfterSave = (result: ActionResult<unknown>, draft: string): string | null =>
  !result.ok && result.network ? draft : null;

/** A number field's text as the value to send: a number when it is one, else the text (the server refuses it). */
export function numberValue(text: string): number | string {
  const t = text.trim();
  const n = Number(t);
  return t !== '' && Number.isFinite(n) ? n : t;
}

/** The ageing threshold field: empty saves null (G5, no hidden default). */
export const ageingValue = (text: string): number | string | null => (text.trim() === '' ? null : numberValue(text));

/** The label of a key in the change history. */
export const SETTING_LABELS: Record<SettingKey, string> = {
  pricingEnabled: 'Pricing',
  leadSlaHours: 'Lead timer',
  requireEditToken: 'Code before a tag edit',
  notifyChannels: 'How it reaches me',
  lateLeadAudience: 'Who hears about a late lead',
  autoSendWishes: 'Send wishes automatically',
  staffNotifyChannels: 'How staff hear',
  karigarNotifyChannels: 'How karigars hear',
  ageingThresholdDays: 'Gold sitting too long',
  metalPoolEnabled: 'Metal pool',
};
