import type { SettingKey, Settings } from '@goldsmith/shared';
import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { ActionResult } from '../../query/action-controller';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { ActionButton, ActionError, Input, QueryBoundary, cn } from '../ui';
import { draftAfterSave, numberValue, setSettingAction, settingsQuery } from './settings-queries';
import type { SettingsRead } from './settings-queries';

/** One rule's save: the server's answer and its sentence, shown beside the rule (EP-08-S5). */
export interface SaveHandle {
  save: (value: unknown) => Promise<ActionResult<unknown>>;
  retry: () => void;
  busy: boolean;
  refusal: { message: string } | null;
  maybeNotSaved: boolean;
}

/** Saves `key` through Set Setting with the version the screen read (EP-13-S2 AC5). */
export function useSettingSave(key: SettingKey, version: number): SaveHandle {
  const action = useAction(setSettingAction);
  return {
    save: (value) => action.run({ key, value, version }),
    retry: () => void action.retry(),
    busy: action.busy,
    refusal: action.refusal,
    maybeNotSaved: action.maybeNotSaved,
  };
}

/** The refusal or "may not have been saved" line of one rule. */
export function SaveError({ handle }: { handle: SaveHandle }) {
  return (
    <div className="mt-2">
      <ActionError refusal={handle.refusal} maybeNotSaved={handle.maybeNotSaved} onRetry={handle.retry} busy={handle.busy} />
    </div>
  );
}

export function RuleToggle({ on, label, onChange, disabled }: { on: boolean; label: string; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cn(
        'inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm font-semibold disabled:opacity-60',
        on ? 'border-live bg-live-soft text-live' : 'border-line-2 bg-surface text-ink-3',
      )}
    >
      <span aria-hidden className={cn('h-2.5 w-2.5 rounded-full', on ? 'bg-live' : 'bg-ink-4')} />
      {label}
    </button>
  );
}

function RuleSegment<T extends string>({
  value,
  options,
  onChange,
  disabled,
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div role="radiogroup" className="inline-flex rounded-lg border border-line-2 bg-surface p-0.5">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          disabled={disabled}
          onClick={() => onChange(o.id)}
          className={cn('min-h-10 rounded-md px-3 text-sm font-semibold', value === o.id ? 'bg-gold text-ink' : 'text-ink-3 hover:bg-paper')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** EP-13-S4. The field shows the stored hours until the owner types; after a refusal it shows the stored hours again (S13 AC3). */
export function LeadHoursField({ stored, handle }: { stored: number; handle: SaveHandle }) {
  const [draft, setDraft] = useState<string | null>(null);
  const dirty = draft !== null && draft.trim() !== '' && numberValue(draft) !== stored;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (draft === null) return;
    setDraft(draftAfterSave(await handle.save(numberValue(draft)), draft));
  };
  return (
    <div>
      <p className="text-sm font-semibold text-ink-2">A lead is late after</p>
      <form className="mt-2 flex flex-wrap items-center gap-2" onSubmit={submit}>
        <Input
          type="number"
          min={1}
          step={1}
          inputMode="numeric"
          value={draft ?? String(stored)}
          onChange={(e) => setDraft(e.target.value)}
          aria-label="Hours before a lead is late"
          className="w-24 font-mono"
        />
        <span className="text-sm text-ink-2">hours (clock hours)</span>
        <ActionButton type="submit" variant={dirty ? 'primary' : 'secondary'} disabled={!dirty} busy={handle.busy}>
          Set
        </ActionButton>
      </form>
      <SaveError handle={handle} />
    </div>
  );
}

/** EP-13-S5. */
export function AudienceField({ stored, handle }: { stored: Settings['lateLeadAudience']; handle: SaveHandle }) {
  return (
    <div>
      <p className="text-sm font-semibold text-ink-2">Who hears about a late lead</p>
      <div className="mt-2">
        <RuleSegment
          value={stored}
          disabled={handle.busy}
          options={[
            { id: 'staff_then_owner', label: 'Staff first, then me' },
            { id: 'owner_only', label: 'Only me' },
          ]}
          onChange={(v) => void handle.save(v)}
        />
      </div>
      <SaveError handle={handle} />
    </div>
  );
}

/**
 * EP-13-S6 (the owner's channels) and the EP-11 staff and karigar channels. All three off is
 * refused by the server: "Keep at least one way to reach you (them) switched on."
 */
export function ChannelsField({
  stored,
  handle,
  title = 'How it reaches me',
}: {
  stored: Settings['notifyChannels'];
  handle: SaveHandle;
  title?: string;
}) {
  const flip = (channel: keyof Settings['notifyChannels'], on: boolean) => void handle.save({ ...stored, [channel]: on });
  return (
    <div>
      <p className="text-sm font-semibold text-ink-2">{title}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <RuleToggle on={stored.whatsapp} label="WhatsApp" disabled={handle.busy} onChange={(v) => flip('whatsapp', v)} />
        <RuleToggle on={stored.app} label="In the app" disabled={handle.busy} onChange={(v) => flip('app', v)} />
        <RuleToggle on={stored.email} label="Email" disabled={handle.busy} onChange={(v) => flip('email', v)} />
      </div>
      <SaveError handle={handle} />
    </div>
  );
}

/** EP-13-S10. G18: the owner may switch the code off. */
export function EditTokenField({ stored, handle }: { stored: boolean; handle: SaveHandle }) {
  return (
    <div>
      <p className="text-sm font-semibold text-ink-2">Code before a tag edit</p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <RuleToggle on={stored} label={stored ? 'On' : 'Off'} disabled={handle.busy} onChange={(v) => void handle.save(v)} />
        <span className="text-sm text-ink-3">Staff must get your WhatsApp code first.</span>
      </div>
      <SaveError handle={handle} />
    </div>
  );
}

/** The rules behind the alerts, from the server, for a read the screen already holds. */
export function ShopRulesFields({ read, children }: { read: SettingsRead; children?: ReactNode }) {
  const { settings, version } = read;
  const lead = useSettingSave('leadSlaHours', version);
  const audience = useSettingSave('lateLeadAudience', version);
  const channels = useSettingSave('notifyChannels', version);
  const token = useSettingSave('requireEditToken', version);
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <LeadHoursField stored={settings.leadSlaHours} handle={lead} />
      {children}
      <AudienceField stored={settings.lateLeadAudience} handle={audience} />
      <ChannelsField stored={settings.notifyChannels} handle={channels} />
      <div className="lg:col-span-2">
        <EditTokenField stored={settings.requireEditToken} handle={token} />
      </div>
    </div>
  );
}

/** The lead timer, late-lead audience, channels and edit-code rule, read from and saved to the server (EP-13-S4 to S6, S10). */
export function ShopRules({ children }: { children?: ReactNode }) {
  const query = useQuery(settingsQuery);
  return (
    <QueryBoundary label="shop rules" query={query}>
      {query.data && <ShopRulesFields read={query.data}>{children}</ShopRulesFields>}
    </QueryBoundary>
  );
}
