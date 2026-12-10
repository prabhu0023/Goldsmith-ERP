import { fmtAuditTime } from '@goldsmith/shared';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { useQuery } from '../../query/use-query';
import { pagedBoundaryQuery, usePagedQuery } from '../../query/use-paged-query';
import { useSession } from '../../shell/session-context';
import { ReferenceLists } from '../reference/ReferenceLists';
import { ActionButton, Button, Card, Input, PageHeader, QueryBoundary, ReadError, SectionLabel } from '../ui';
import { AutoSendWishesField } from './AutoSendWishesSwitch';
import { ageingValue, draftAfterSave, SETTING_LABELS, settingsQuery } from './settings-queries';
import type { SettingChange, SettingsRead } from './settings-queries';
import { ChannelsField, RuleToggle, SaveError, type SaveHandle, ShopRulesFields, useSettingSave } from './ShopRules';

/** Owner only (EP-13-S13): every shop rule from the server on one page, and the history of changes. */
export function ShopSettings() {
  const { can } = useSession();
  if (!can('setSetting')) {
    return (
      <div>
        <PageHeader title="Shop settings" />
        <Card>
          <p className="text-[15px] text-ink-2">Only the owner can change the shop rules.</p>
        </Card>
      </div>
    );
  }
  return <SettingsPage />;
}

function SettingsPage() {
  const { shopName } = useSession();
  const query = useQuery(settingsQuery);
  return (
    <div>
      <PageHeader
        title="Shop settings"
        subtitle="The shop rules in one place. The server checks every change and keeps it in the history."
        actions={
          <a href="#change-history" className="text-sm font-semibold text-gold-ink underline">
            See the change history
          </a>
        }
      />
      <div className="space-y-6">
        <QueryBoundary label="shop settings" query={query}>
          {query.data && <SettingsBody read={query.data} shopName={shopName} />}
        </QueryBoundary>
        <ReferenceLists />
        <ChangeHistory />
      </div>
    </div>
  );
}

function SettingsBody({ read, shopName }: { read: SettingsRead; shopName: string }) {
  const ageing = useSettingSave('ageingThresholdDays', read.version);
  const pricing = useSettingSave('pricingEnabled', read.version);
  const metalPool = useSettingSave('metalPoolEnabled', read.version);
  const staffChannels = useSettingSave('staffNotifyChannels', read.version);
  const karigarChannels = useSettingSave('karigarNotifyChannels', read.version);
  return (
    <div className="space-y-6">
      <Card>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-ink-3">Shop</dt>
          <dd className="font-semibold text-ink">{shopName}</dd>
          <dt className="text-ink-3">Location</dt>
          <dd className="text-ink">{read.location.name}</dd>
          <dt className="text-ink-3">Last changed</dt>
          <dd className="text-ink">
            {read.updatedAt ? `${fmtAuditTime(read.updatedAt)}${read.updatedBy ? ` · ${read.updatedBy}` : ''}` : 'Not changed since the shop was set up'}
          </dd>
        </dl>
      </Card>
      <section>
        <SectionLabel className="mb-3">The rules behind the alerts</SectionLabel>
        <Card>
          <ShopRulesFields read={read} />
        </Card>
      </section>
      <section>
        <SectionLabel className="mb-3">Notices for staff and karigars</SectionLabel>
        <Card>
          <div className="grid gap-6 lg:grid-cols-2">
            <ChannelsField title="How staff hear" stored={read.settings.staffNotifyChannels} handle={staffChannels} />
            <ChannelsField title="How karigars hear" stored={read.settings.karigarNotifyChannels} handle={karigarChannels} />
          </div>
        </Card>
      </section>
      <section>
        <SectionLabel className="mb-3">Wishes</SectionLabel>
        <Card className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold text-ink">Send wishes automatically at 9 am</h2>
            <p className="mt-1 text-sm text-ink-3">On, each morning's birthdays and anniversaries go out on WhatsApp on their own.</p>
          </div>
          <AutoSendWishesField read={read} />
        </Card>
      </section>
      <section>
        <SectionLabel className="mb-3">Stock</SectionLabel>
        <Card>
          <AgeingField stored={read.settings.ageingThresholdDays} handle={ageing} />
        </Card>
      </section>
      <section>
        <SectionLabel className="mb-3">Pricing</SectionLabel>
        <Card>
          <PricingField stored={read.settings.pricingEnabled} handle={pricing} />
        </Card>
      </section>
      <section>
        <SectionLabel className="mb-3">Metal pool</SectionLabel>
        <Card>
          <MetalPoolField stored={read.settings.metalPoolEnabled} handle={metalPool} />
        </Card>
      </section>
    </div>
  );
}

/** EP-13-S8. Empty is "Not set" (G5: no hidden default); Clear saves null. */
export function AgeingField({ stored, handle }: { stored: number | null; handle: SaveHandle }) {
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? (stored === null ? '' : String(stored));
  const value = ageingValue(text);
  const dirty = draft !== null && value !== null && value !== stored;
  const save = async (next: unknown, typed: string) => setDraft(draftAfterSave(await handle.save(next), typed));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (dirty) void save(value, text);
  };
  return (
    <div>
      <p className="text-sm font-semibold text-ink-2">Gold sitting too long after</p>
      <p className="mt-1 text-sm text-ink-3">{stored === null ? 'Not set' : `${stored} days in stock`}</p>
      <form className="mt-2 flex flex-wrap items-center gap-2" onSubmit={submit}>
        <Input
          type="number"
          min={1}
          step={1}
          inputMode="numeric"
          value={text}
          placeholder="Not set"
          onChange={(e) => setDraft(e.target.value)}
          aria-label="Days before gold counts as sitting too long"
          className="w-24 font-mono"
        />
        <span className="text-sm text-ink-2">days</span>
        <ActionButton type="submit" variant={dirty ? 'primary' : 'secondary'} disabled={!dirty} busy={handle.busy}>
          Set
        </ActionButton>
        {stored !== null && (
          <ActionButton variant="ghost" busy={handle.busy} onClick={() => void save(null, text)}>
            Clear
          </ActionButton>
        )}
      </form>
      <SaveError handle={handle} />
    </div>
  );
}

/** EP-13-S9 (mockup 15: one switch, owner-level, defaults off). The value sockets follow it on every screen. */
export function PricingField({ stored, handle }: { stored: boolean; handle: SaveHandle }) {
  return (
    <div>
      <p className="text-sm font-semibold text-ink-2">Pricing · {stored ? 'On' : 'Off'}</p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <RuleToggle on={stored} label={stored ? 'On' : 'Off'} disabled={handle.busy} onChange={(v) => void handle.save(v)} />
        <span className="text-sm text-ink-3">One switch, owner-level, defaults off. Weights never change; only the value sockets fill or collapse.</span>
      </div>
      <SaveError handle={handle} />
    </div>
  );
}

/** The metal pool switch: off by default; the ledger, its screens and the pool tiles show only when on. */
export function MetalPoolField({ stored, handle }: { stored: boolean; handle: SaveHandle }) {
  return (
    <div>
      <p className="text-sm font-semibold text-ink-2">Metal pool · {stored ? 'On' : 'Off'}</p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <RuleToggle on={stored} label={stored ? 'On' : 'Off'} disabled={handle.busy} onChange={(v) => void handle.save(v)} />
        <span className="text-sm text-ink-3">
          Off: a job keeps the gold issued to the karigar, but nothing is drawn from a pool balance and the pool screens are hidden. On: gold is issued
          from the pool and comes back to it.
        </span>
      </div>
      <SaveError handle={handle} />
    </div>
  );
}

/** EP-13-S3 AC4: accepted changes, newest first, one page at a time. */
function ChangeHistory() {
  const list = usePagedQuery({ op: 'listSettingChanges', input: {} });
  return (
    <section id="change-history">
      <SectionLabel className="mb-3">Change history</SectionLabel>
      <QueryBoundary label="change history" query={pagedBoundaryQuery(list)}>
        <SettingChanges changes={list.items} />
      </QueryBoundary>
      {list.loadMoreError && (
        <div className="mt-3">
          <ReadError label="change history" message={list.loadMoreError.message} code={list.loadMoreError.code} onRetry={list.loadMore} />
        </div>
      )}
      {list.loadingMore && <p className="mt-3 text-sm text-ink-3">Loading the change history…</p>}
      {list.hasMore && !list.loadingMore && !list.loadMoreError && (
        <div className="mt-4">
          <Button onClick={list.loadMore}>Load more</Button>
        </div>
      )}
    </section>
  );
}

export function SettingChanges({ changes }: { changes: SettingChange[] }) {
  if (changes.length === 0) {
    return (
      <Card>
        <p className="text-[15px] text-ink-2">No rule has been changed yet.</p>
      </Card>
    );
  }
  return (
    <ul className="space-y-2">
      {changes.map((c) => (
        <li key={c.id} className="rounded-xl border border-line bg-surface p-4">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-sm font-semibold text-ink-2">{SETTING_LABELS[c.key]}</span>
            <span className="ml-auto text-sm text-ink-3">
              {fmtAuditTime(c.at)} · {c.actorName}
            </span>
          </span>
          {c.summary && <span className="mt-2 block font-mono text-[15px] text-ink">{c.summary}</span>}
        </li>
      ))}
    </ul>
  );
}
