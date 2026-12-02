import { WISH_MESSAGES, WISH_OCCASIONS, type WishOccasion } from '@goldsmith/shared';
import { useState } from 'react';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useSession } from '../../shell/session-context';
import { AutoSendWishesSwitch } from '../settings/AutoSendWishesSwitch';
import { ActionButton, ActionError, Button, Card, Field, Input, Notice, PageHeader, QueryBoundary, SectionLabel, Select, StatusChip, Textarea, cn } from '../ui';
import { PhonePreview } from './util';
import {
  type QueueItem,
  type WishSetup,
  type WishSlot,
  activeSlots,
  previewQuery,
  queueQuery,
  rowKey,
  sendOutcomeLine,
  sendWishesAction,
  sentQuery,
  sentStatusLine,
  setupQuery,
  updateWishSendersAction,
  updateWishTemplateAction,
} from './wishes-queries';
const initials = (name: string): string =>
  name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w))
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
interface Previewing {
  customerId: string;
  occasion: WishOccasion;
}
/**
 * Birthdays and anniversaries of today and tomorrow, from the server (EP-33). The server decides
 * each row's consent line and action; a customer who is not opted in is shown with a phone link and
 * is never messaged. The owner sets the two senders and the message per occasion.
 */
export function Wishes() {
  const setup = useQuery(setupQuery);
  const [chosenSlot, setChosenSlot] = useState<WishSlot | undefined>(undefined);
  const [previewing, setPreviewing] = useState<Previewing | null>(null);
  const slots = setup.data ? activeSlots(setup.data) : [];
  const senderSlot = slots.find((s) => s.slot === chosenSlot)?.slot ?? slots.find((s) => s.isDefault)?.slot;
  const togglePreview = (p: Previewing) =>
    setPreviewing(previewing && rowKey(previewing) === rowKey(p) ? null : p);
  return (
    <div>
      <PageHeader title="Wishes" subtitle="Birthdays and anniversaries come up on their own. Send with a tap, or let it send itself." />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          <Card className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              <h2 className="text-[15px] font-semibold text-ink">Send wishes automatically at 9 am</h2>
              <p className="mt-1 text-sm text-ink-3">On, each morning's birthdays and anniversaries go out on WhatsApp without you lifting a finger.</p>
            </div>
            <AutoSendWishesSwitch />
          </Card>
          <ComingUp senderSlot={senderSlot} previewing={previewing} onPreview={togglePreview} />
          <SentToday />
        </div>
        <aside className="space-y-6">
          <QueryBoundary label="wish setup" query={setup}>
            {setup.data && (
              <>
                <SentFrom setup={setup.data} chosen={senderSlot} onChoose={setChosenSlot} />
                <TheMessages setup={setup.data} />
              </>
            )}
          </QueryBoundary>
          {previewing && <WishPreviewCard customerId={previewing.customerId} occasion={previewing.occasion} senderSlot={senderSlot} />}
          <p className="text-[13px] text-ink-3">
            The dates come straight off each customer's profile. This is contact and goodwill only. A customer who is not opted in is still shown so you can reach
            them another way, but they are never messaged.
          </p>
        </aside>
      </div>
    </div>
  );
}
/** "Coming up · N" (EP-33-S3, S4, S6). */
function ComingUp({
  senderSlot,
  previewing,
  onPreview,
}: {
  senderSlot: WishSlot | undefined;
  previewing: Previewing | null;
  onPreview: (p: Previewing) => void;
}) {
  const queue = useQuery(queueQuery);
  const send = useAction(sendWishesAction);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [outcomes, setOutcomes] = useState<string[]>([]);
  const items = queue.data?.items ?? [];
  const nameOf = (customerId: string) => items.find((i) => i.customerId === customerId)?.name ?? customerId;
  const run = async (rows: readonly QueueItem[]) => {
    const answer = await send.run({ items: rows.map((r) => ({ customerId: r.customerId, occasion: r.occasion })), senderSlot });
    if (answer.ok) {
      setOutcomes(answer.data.results.map((r) => sendOutcomeLine(r, nameOf(r.customerId))));
      setSelected(new Set());
    }
  };
  const toggle = (key: string) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setSelected(next);
  };
  const chosenRows = items.filter((r) => r.action === 'send_now' && selected.has(rowKey(r)));
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <SectionLabel>Coming up · {queue.data?.count ?? 0}</SectionLabel>
        {items.some((r) => r.action === 'send_now') && (
          <ActionButton variant="primary" busy={send.busy} disabledReason={chosenRows.length === 0 ? 'Tick the customers to send to.' : undefined} onClick={() => void run(chosenRows)}>
            Send selected ({chosenRows.length})
          </ActionButton>
        )}
      </div>
      <ActionError refusal={send.refusal} maybeNotSaved={send.maybeNotSaved} onRetry={() => void send.retry()} busy={send.busy} />
      {outcomes.length > 0 && (
        <Notice tone="live">
          <ul>
            {outcomes.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Notice>
      )}
      <QueryBoundary label="wishes queue" query={queue}>
        {queue.data &&
          (items.length === 0 ? (
            <Card>
              <p className="text-[15px] text-ink-2">No birthdays or anniversaries today or tomorrow.</p>
            </Card>
          ) : (
            <ul className="space-y-2">
              {items.map((row) => (
                <QueueRow
                  key={rowKey(row)}
                  row={row}
                  selected={selected.has(rowKey(row))}
                  onToggle={() => toggle(rowKey(row))}
                  onSend={() => void run([row])}
                  busy={send.busy}
                  previewOpen={previewing !== null && rowKey(previewing) === rowKey(row)}
                  onPreview={() => onPreview({ customerId: row.customerId, occasion: row.occasion })}
                />
              ))}
            </ul>
          ))}
      </QueryBoundary>
    </section>
  );
}
function QueueRow({
  row,
  selected,
  onToggle,
  onSend,
  busy,
  previewOpen,
  onPreview,
}: {
  row: QueueItem;
  selected: boolean;
  onToggle: () => void;
  onSend: () => void;
  busy: boolean;
  previewOpen: boolean;
  onPreview: () => void;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-surface p-4">
      {row.action === 'send_now' && (
        <input type="checkbox" className="h-5 w-5" checked={selected} onChange={onToggle} aria-label={`Select ${row.name}`} />
      )}
      <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gold-soft text-sm font-bold text-gold-ink">
        {initials(row.name)}
      </span>
      <span className="min-w-[14rem] flex-1">
        <span className="block text-[15px] font-semibold text-ink">
          {row.name} · {row.occasion} {row.when}
        </span>
        <span className="block text-sm text-ink-3">{row.groupLine}</span>
        <span className="mt-1 block">
          <StatusChip tone={row.optedIn ? 'live' : 'closed'} label={row.consentLine} />
        </span>
      </span>
      <Button onClick={onPreview} aria-expanded={previewOpen}>
        Preview
      </Button>
      {row.action === 'send_now' && (
        <ActionButton variant="primary" busy={busy} onClick={onSend}>
          Send now
        </ActionButton>
      )}
      {row.action === 'call_instead' && row.phone && (
        <a href={`tel:${row.phone}`} className="text-sm font-semibold text-ink-2 underline">
          Call instead · {row.phone}
        </a>
      )}
      {row.action === 'sent' && row.wish && <span className="text-sm font-semibold text-ink-2">{sentStatusLine(row.wish)}</span>}
    </li>
  );
}
/** "Sent today · N" with each wish's delivery state (EP-33-S12). */
function SentToday() {
  const sent = useQuery(sentQuery);
  return (
    <section>
      <SectionLabel className="mb-3">Sent today · {sent.data?.todayCount ?? 0}</SectionLabel>
      <QueryBoundary label="sent wishes" query={sent}>
        {sent.data &&
          (sent.data.items.length === 0 ? (
            <p className="text-sm text-ink-3">No wish has gone out today.</p>
          ) : (
            <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
              {sent.data.items.map((w) => (
                <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                  <span className="font-semibold text-ink">
                    {w.customerName} · {w.occasion}
                  </span>
                  <span className={cn(w.status === 'failed' ? 'font-semibold text-stop' : 'text-ink-3')}>
                    {w.senderName ? `from ${w.senderName} · ` : ''}
                    {sentStatusLine(w)}
                  </span>
                </li>
              ))}
            </ul>
          ))}
      </QueryBoundary>
    </section>
  );
}
/** The active wish slots to send from, and the owner's form for both slots (EP-33-S7). */
function SentFrom({ setup, chosen, onChoose }: { setup: WishSetup; chosen: WishSlot | undefined; onChoose: (slot: WishSlot) => void }) {
  const { can } = useSession();
  const slots = activeSlots(setup);
  return (
    <Card>
      <SectionLabel className="mb-2">Sent from</SectionLabel>
      {slots.length === 0 ? (
        <p className="mb-3 text-sm text-ink-3">No wish sender is set, so wishes go from the shop's WhatsApp number.</p>
      ) : (
        <div role="radiogroup" aria-label="Sent from" className="flex flex-wrap gap-2">
          {slots.map((s) => (
            <button
              key={s.slot}
              type="button"
              role="radio"
              aria-checked={chosen === s.slot}
              onClick={() => onChoose(s.slot)}
              className={cn(
                'min-h-11 rounded-full border px-4 text-sm font-semibold',
                chosen === s.slot ? 'border-gold bg-gold-soft text-gold-ink' : 'border-line-2 bg-surface text-ink-2 hover:bg-paper',
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
      )}
      <p className="mt-3 text-[13px] text-ink-3">Wishes feel personal when they come from a known name.</p>
      {can('updateWishSenders') && <SendersForm setup={setup} />}
    </Card>
  );
}
interface SlotDraft {
  identity: string;
  displayName: string;
  active: boolean;
}
function slotDraft(setup: WishSetup, slot: WishSlot): SlotDraft {
  const i = setup.senders.identities.find((x) => x.wishSlot === slot);
  return { identity: i?.name ?? '', displayName: i?.wishDisplayName ?? '', active: i?.active ?? true };
}
function SendersForm({ setup }: { setup: WishSetup }) {
  const save = useAction(updateWishSendersAction);
  const [drafts, setDrafts] = useState<Record<WishSlot, SlotDraft>>({ 1: slotDraft(setup, 1), 2: slotDraft(setup, 2) });
  const [defaultSlot, setDefaultSlot] = useState<WishSlot>(setup.senders.identities.find((i) => i.isDefault)?.wishSlot ?? 1);
  const edit = (slot: WishSlot, change: Partial<SlotDraft>) => setDrafts({ ...drafts, [slot]: { ...drafts[slot], ...change } });
  const submit = () => {
    const slots = ([1, 2] as const)
      .filter((slot) => drafts[slot].identity !== '')
      .map((slot) => ({ slot, identity: drafts[slot].identity, displayName: drafts[slot].displayName, active: drafts[slot].active }));
    void save.run({ version: setup.senders.version, slots, defaultSlot });
  };
  return (
    <div className="mt-4 space-y-4 border-t border-line pt-4">
      <p className="text-sm font-semibold text-ink-2">Set the senders</p>
      {([1, 2] as const).map((slot) => (
        <fieldset key={slot} className="space-y-2">
          <legend className="text-sm font-semibold text-ink-2">Sender {slot}</legend>
          <Field label="WhatsApp number">
            <Select value={drafts[slot].identity} onChange={(e) => edit(slot, { identity: e.target.value })}>
              <option value="">Not used</option>
              {setup.senders.identities.map((i) => (
                <option key={i.name} value={i.name}>
                  {i.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Name shown on wishes">
            <Input value={drafts[slot].displayName} onChange={(e) => edit(slot, { displayName: e.target.value })} autoComplete="off" />
          </Field>
          <label className="flex items-center gap-2 text-sm text-ink-2">
            <input type="checkbox" checked={drafts[slot].active} onChange={(e) => edit(slot, { active: e.target.checked })} />
            Switched on for wishes
          </label>
          <label className="flex items-center gap-2 text-sm text-ink-2">
            <input type="radio" name="wish-default-sender" checked={defaultSlot === slot} onChange={() => setDefaultSlot(slot)} />
            Default sender
          </label>
        </fieldset>
      ))}
      <ActionButton size="sm" busy={save.busy} onClick={submit}>
        Save the senders
      </ActionButton>
      <ActionError refusal={save.refusal} maybeNotSaved={save.maybeNotSaved} onRetry={() => void save.retry()} busy={save.busy} />
    </div>
  );
}
const APPROVAL_LINE = (t: WishSetup['templates'][number]): { tone: 'live' | 'wait' | 'stop' | 'closed'; label: string } => {
  if (t.approval === 'pending') return { tone: 'wait', label: WISH_MESSAGES.waitingApproval };
  if (t.approval === 'rejected') return { tone: 'stop', label: `Rejected by WhatsApp: ${t.rejectionReason ?? 'no reason given'}` };
  if (t.approval === 'not_registered') return { tone: 'closed', label: 'Not registered with WhatsApp' };
  return { tone: 'live', label: 'Approved by WhatsApp' };
};
/** Each occasion's message and its WhatsApp approval; the owner edits it (EP-33-S8). */
function TheMessages({ setup }: { setup: WishSetup }) {
  const { can } = useSession();
  return (
    <Card>
      <SectionLabel className="mb-2">The messages</SectionLabel>
      {WISH_OCCASIONS.map((occasion) => {
        const t = setup.templates.find((x) => x.occasion === occasion);
        if (!t) return null;
        const approval = APPROVAL_LINE(t);
        return (
          <div key={occasion} className="mb-4 last:mb-0">
            <p className="mb-1 text-sm font-semibold capitalize text-ink-2">{occasion}</p>
            <p className="rounded-lg bg-paper p-3 text-sm text-ink-2">{t.text}</p>
            <span className="mt-1 block">
              <StatusChip tone={approval.tone} label={approval.label} />
            </span>
            {t.approval !== 'approved' && t.sendingText && (
              <p className="mt-1 text-[13px] text-ink-3">Until then wishes send the approved message: {t.sendingText}</p>
            )}
            {can('updateWishTemplate') && <EditMessage occasion={occasion} stored={t.text} />}
          </div>
        );
      })}
      <p className="text-[13px] text-ink-3">{'{name}'} fills in per person. Edit once, applies to all.</p>
    </Card>
  );
}
function EditMessage({ occasion, stored }: { occasion: WishOccasion; stored: string }) {
  const save = useAction(updateWishTemplateAction);
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? stored;
  const submit = async () => {
    const answer = await save.run({ occasion, text });
    if (answer.ok) setDraft(null);
  };
  const refusal = save.refusal && !save.maybeNotSaved ? save.refusal.message : undefined;
  return (
    <div className="mt-2 space-y-2">
      <Field label="Edit the message" error={refusal}>
        <Textarea aria-label={`The ${occasion} message`} value={text} onChange={(e) => setDraft(e.target.value)} />
      </Field>
      <ActionButton size="sm" busy={save.busy} onClick={() => void submit()}>
        Save the {occasion} message
      </ActionButton>
      <ActionError refusal={null} maybeNotSaved={save.maybeNotSaved} onRetry={() => void save.retry()} busy={save.busy} />
    </div>
  );
}
/** "How it will read": the server fills the name and names the sender (EP-33-S11). */
export function WishPreviewCard({ customerId, occasion, senderSlot }: { customerId: string; occasion: WishOccasion; senderSlot: WishSlot | undefined }) {
  const preview = useQuery(previewQuery(senderSlot ? { customerId, occasion, senderSlot } : { customerId, occasion }));
  return (
    <Card>
      <SectionLabel className="mb-3">How it will read</SectionLabel>
      <QueryBoundary label="preview" query={preview}>
        {preview.data && (
          <>
            <PhonePreview footer={<p className="text-[13px] text-ink-3">From {preview.data.senderName ?? 'the shop'}</p>}>{preview.data.text}</PhonePreview>
            {preview.data.waitingForApproval && <p className="mt-2 text-[13px] text-ink-3">{WISH_MESSAGES.waitingApproval}</p>}
          </>
        )}
      </QueryBoundary>
    </Card>
  );
}
