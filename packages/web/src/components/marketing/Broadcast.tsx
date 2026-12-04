import { AUDIENCES, type Audience, BROADCAST_MESSAGES, fmtAuditTime } from '@goldsmith/shared';
import { useEffect, useRef, useState } from 'react';
import { pagedBoundaryQuery, usePagedQuery } from '../../query/use-paged-query';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { ActionButton, ActionError, Button, Card, Field, Input, Modal, Notice, PageHeader, QueryBoundary, ReadError, SectionLabel, Select, cn } from '../ui';
import { LINKS_PER_CALL, linksById, photoLinksQuery } from '../stock/stock-queries';
import { PhonePreview } from './util';
import {
  type BroadcastDraft,
  type DraftPiece,
  type ShareablePiece,
  ageingDraftAction,
  arrivedFromAgeingAlert,
  attachedLine,
  audienceLine,
  audienceQuery,
  cancelScheduleAction,
  chipLabel,
  createDraftAction,
  deliveredLine,
  draftQuery,
  droppedTags,
  failedLine,
  failedReasonLine,
  goingToLine,
  initialsOf,
  leftOutLine,
  pickerInput,
  previewQuery,
  removalLine,
  repliedLine,
  scheduleBroadcastAction,
  sendBroadcastAction,
  statusQuery,
  templatesQuery,
  updateDraftAction,
} from './broadcast-queries';

const PICK_AUDIENCE_FIRST = 'Pick who hears it first.';

/**
 * Send a broadcast on WhatsApp (EP-34). Who hears it, the fixed approved message, the pieces to
 * show, the preview, Send or Later, and after a send the counts and the replies, all from the
 * server. The message is not edited (D8 option A). The server decides every count, refusal and
 * piece; this screen holds only the draft's id and what the person typed.
 */
export function Broadcast() {
  const { route } = useNavigation();
  return <BroadcastScreen fromAgeingAlert={arrivedFromAgeingAlert(route.params)} />;
}

/** The screen for a draft already started (a test or a return to one) or a new one. */
export function BroadcastScreen({ fromAgeingAlert = false, initialDraftId = null }: { fromAgeingAlert?: boolean; initialDraftId?: string | null }) {
  const [draftId, setDraftId] = useState<string | null>(initialDraftId);
  const [leftOut, setLeftOut] = useState<string[]>([]);
  const [scheduledFor, setScheduledFor] = useState<string | null>(null);
  const [dropped, setDropped] = useState<string[]>([]);
  const removedByMe = useRef<Set<string>>(new Set());
  const draft = useQuery(draftQuery(draftId));
  const create = useAction(createDraftAction);
  const update = useAction(updateDraftAction);
  const ageing = useAction(ageingDraftAction);
  const startedFromAlert = useRef(false);
  const d = draft.data;

  // The owner arrived from "Push on WhatsApp": the server picks the pieces, so the value is not read. Once only.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `ageing.run` is a new function each render; the ref guard makes this run once
  useEffect(() => {
    if (!fromAgeingAlert || startedFromAlert.current) return;
    startedFromAlert.current = true;
    void ageing.run({}).then((answer) => {
      if (answer.ok) {
        setDraftId(answer.data.id);
        setLeftOut(answer.data.leftOutTags);
      }
    });
  }, [fromAgeingAlert]);

  // A refetch that drops a piece the person did not remove means it was sold or scrapped meanwhile (EP-34-S8).
  const [seen, setSeen] = useState<{ draftId: string; tags: string[] } | null>(null);
  const tags = d?.pieces.map((p) => p.id);
  if (draftId !== null && tags && (seen === null || seen.draftId !== draftId || seen.tags.join() !== tags.join())) {
    if (seen && seen.draftId === draftId) {
      const gone = droppedTags(seen.tags, tags).filter((t) => !removedByMe.current.has(t));
      if (gone.length > 0) setDropped([...dropped, ...gone.filter((t) => !dropped.includes(t))]);
    }
    setSeen({ draftId, tags });
  }

  const editable = d !== undefined && d.status === 'draft';
  const edit = async (change: { audience?: Audience; templateId?: string; pieceIds?: string[] }) => {
    if (draftId === null) {
      if (change.audience === undefined) return;
      const answer = await create.run({ audience: change.audience });
      if (answer.ok) setDraftId(answer.data.id);
      return;
    }
    if (!d) return;
    await update.run({ broadcastId: draftId, version: d.version, ...change });
  };
  const attachedIds = d?.pieces.map((p) => p.id) ?? [];
  const reset = () => {
    setDraftId(null);
    setLeftOut([]);
    setScheduledFor(null);
    setDropped([]);
    removedByMe.current = new Set();
    setSeen(null);
  };
  const [picking, setPicking] = useState(false);
  const leftOutSentence = leftOutLine(leftOut);
  const busy = create.busy || update.busy;
  const canEdit = (draftId === null || editable) && !busy;

  return (
    <div>
      <PageHeader title="Send a broadcast on WhatsApp" subtitle="Pick who hears it, choose the message, see it as they will. Only customers who opted in are counted." />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          {ageing.refusal && <Notice tone="stop">{ageing.refusal.message}</Notice>}
          {ageing.busy && <Notice tone="wait">Getting the pieces that have sat the longest…</Notice>}
          {leftOutSentence && <Notice tone="wait">{leftOutSentence}</Notice>}
          <WhoHearsIt audience={d?.audience ?? null} disabled={!canEdit} onPick={(a) => void edit({ audience: a })} />
          <ActionError refusal={null} maybeNotSaved={create.maybeNotSaved || update.maybeNotSaved} onRetry={() => void (create.maybeNotSaved ? create.retry() : update.retry())} busy={busy} />
          {(create.refusal || update.refusal) && <Notice tone="stop">{(create.refusal ?? update.refusal)?.message}</Notice>}
          <Card>
            <SectionLabel className="mb-3">What you send</SectionLabel>
            <TemplateField
              templateId={d?.template?.id ?? null}
              disabled={!canEdit || draftId === null}
              hint={draftId === null ? PICK_AUDIENCE_FIRST : undefined}
              onPick={(id) => void edit({ templateId: id })}
            />
            <MessageText text={d?.text ?? ''} />
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <span className="text-sm font-semibold text-ink-2">Attach pieces from the catalogue</span>
              <Button disabled={!canEdit || draftId === null} onClick={() => setPicking(true)}>
                Pick pieces
              </Button>
              <span className="text-sm text-ink-3">{attachedLine(attachedIds.length)}</span>
            </div>
            {dropped.length > 0 && (
              <div className="mt-3 space-y-2">
                {dropped.map((tag) => (
                  <Notice key={tag} tone="wait">
                    {removalLine(tag)}
                  </Notice>
                ))}
              </div>
            )}
            {d && d.pieces.length > 0 && (
              <AttachedPieces
                pieces={d.pieces}
                removable={canEdit}
                onRemove={(tag) => {
                  removedByMe.current.add(tag);
                  void edit({ pieceIds: attachedIds.filter((t) => t !== tag) });
                }}
              />
            )}
          </Card>
          {draftId !== null && d && <SendCard draftId={draftId} draft={d} scheduledFor={scheduledFor} onScheduled={setScheduledFor} onNew={reset} />}
          {draftId !== null && d && d.status !== 'draft' && d.status !== 'scheduled' && <StatusPanel broadcastId={draftId} />}
        </div>
        <aside className="space-y-3">
          <SectionLabel>How it lands on their phone</SectionLabel>
          <PreviewPane broadcastId={draftId} />
        </aside>
      </div>
      <PiecePicker
        open={picking}
        attachedIds={attachedIds}
        onClose={() => setPicking(false)}
        onToggle={(tag) => {
          if (attachedIds.includes(tag)) removedByMe.current.add(tag);
          void edit({ pieceIds: attachedIds.includes(tag) ? attachedIds.filter((t) => t !== tag) : [...attachedIds, tag] });
        }}
      />
    </div>
  );
}

/** "WHO HEARS IT": one chip per audience the server lists, and the skipped line (EP-34-S3). */
export function WhoHearsIt({ audience, disabled, onPick }: { audience: Audience | null; disabled: boolean; onPick: (a: Audience) => void }) {
  const counts = useQuery(audienceQuery);
  const rows = counts.data?.audiences ?? [];
  const chosen = rows.find((r) => r.audience === audience);
  return (
    <Card>
      <SectionLabel className="mb-3">Who hears it</SectionLabel>
      <QueryBoundary label="audience counts" query={counts}>
        {counts.data && (
          <>
            <div role="radiogroup" aria-label="Audience" className="flex flex-wrap gap-2">
              {AUDIENCES.map((a) => rows.find((r) => r.audience === a)).flatMap((r) =>
                r ? (
                  <button
                    key={r.audience}
                    type="button"
                    role="radio"
                    aria-checked={audience === r.audience}
                    disabled={disabled}
                    onClick={() => onPick(r.audience)}
                    className={cn(
                      'min-h-11 rounded-full border px-4 text-sm font-semibold disabled:opacity-60',
                      audience === r.audience ? 'border-gold bg-gold-soft text-gold-ink' : 'border-line-2 bg-surface text-ink-2 hover:bg-paper',
                    )}
                  >
                    {chipLabel(r.audience, r.reachable)}
                  </button>
                ) : [],
              )}
            </div>
            {chosen && <p className="mt-3 text-sm text-ink-3">{audienceLine(chosen.reachable, chosen.skipped)}</p>}
          </>
        )}
      </QueryBoundary>
    </Card>
  );
}

/** "Start from a template", with the approval line and options that cannot be picked disabled (EP-34-S4). */
export function TemplateField({
  templateId,
  disabled,
  hint,
  onPick,
}: {
  templateId: string | null;
  disabled: boolean;
  hint?: string;
  onPick: (id: string) => void;
}) {
  const templates = useQuery(templatesQuery);
  const items = templates.data?.items ?? [];
  const current = items.find((t) => t.id === templateId);
  return (
    <QueryBoundary label="message templates" query={templates}>
      <Field label="Start from a template" className="mb-4 max-w-sm" hint={current ? current.approvalLine : hint}>
        <Select value={templateId ?? ''} disabled={disabled} onChange={(e) => e.target.value && onPick(e.target.value)}>
          {templateId === null && <option value="">Pick a template</option>}
          {items.map((t) => (
            <option key={t.id} value={t.id} disabled={!t.selectable}>
              {t.selectable ? t.label : `${t.label} (cannot be sent)`}
            </option>
          ))}
        </Select>
      </Field>
    </QueryBoundary>
  );
}

/** The message as the template has it: read-only, with {name} filled in per person (D8 option A). */
export function MessageText({ text }: { text: string }) {
  return (
    <div>
      <span className="mb-1 block text-[13px] font-semibold text-ink-2">Message</span>
      <p className="min-h-20 whitespace-pre-wrap rounded-lg border border-line bg-paper p-3 text-sm text-ink">
        {text || <span className="text-ink-4">Pick a template to see the message.</span>}
      </p>
      <span className="mt-1 block text-[13px] text-ink-3">{'{name}'} is filled in per person.</span>
    </div>
  );
}

/** The attached pieces with a photo, the name, the tag and the pure gold (EP-34-S5). */
export function AttachedPieces({ pieces, removable, onRemove }: { pieces: readonly DraftPiece[]; removable: boolean; onRemove: (tag: string) => void }) {
  const photos = useQuery(photoLinksQuery(pieces.flatMap((p) => (p.photoFileId ? [p.photoFileId] : [])), 'thumbnail'));
  const urls = linksById(photos.data);
  return (
    <ul className="mt-3 flex flex-wrap gap-2">
      {pieces.map((p) => {
        const url = p.photoFileId ? urls.get(p.photoFileId) : undefined;
        return (
          <li key={p.id} className="flex items-center gap-2 rounded-lg border border-line bg-paper py-1 pl-1 pr-2 text-sm">
            {url ? <img src={url} alt="" className="h-9 w-9 rounded object-cover" /> : <span aria-hidden className="h-9 w-9 rounded bg-closed-soft" />}
            <span className="min-w-0">
              <span className="block font-semibold text-ink">{p.name}</span>
              <span className="block font-mono text-[13px] text-ink-3">
                {p.id} · {p.pureGoldG} g pure gold
              </span>
            </span>
            {removable && (
              <button type="button" aria-label={`Remove ${p.name}`} onClick={() => onRemove(p.id)} className="rounded px-1.5 text-ink-3 hover:bg-closed-soft">
                ×
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The picker over the pieces in stock: search, load more, photo, pure gold to four decimals. No price. */
export function PiecePicker({ open, attachedIds, onClose, onToggle }: { open: boolean; attachedIds: readonly string[]; onClose: () => void; onToggle: (tag: string) => void }) {
  const [term, setTerm] = useState('');
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Attach pieces"
      footer={
        <Button variant="primary" onClick={onClose}>
          Done · {attachedLine(attachedIds.length)}
        </Button>
      }
    >
      <p className="mb-3 text-sm text-ink-3">Only pieces in stock are listed, so nothing sold or scrapped can go out.</p>
      <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search name, tag or style" aria-label="Search pieces" className="mb-3" />
      <PickerList term={term} attachedIds={attachedIds} onToggle={onToggle} />
    </Modal>
  );
}

function PickerList({ term, attachedIds, onToggle }: { term: string; attachedIds: readonly string[]; onToggle: (tag: string) => void }) {
  const list = usePagedQuery({ op: 'listShareablePieces', input: pickerInput(term) });
  const groups: ShareablePiece[][] = [];
  for (let i = 0; i < list.items.length; i += LINKS_PER_CALL) groups.push(list.items.slice(i, i + LINKS_PER_CALL));
  return (
    <QueryBoundary label="pieces in stock" query={pagedBoundaryQuery(list)}>
      <ul className="max-h-80 divide-y divide-line overflow-y-auto">
        {groups.map((group) => (
          <PickerGroup key={group[0].id} items={group} attachedIds={attachedIds} onToggle={onToggle} />
        ))}
        {list.items.length === 0 && <li className="py-3 text-sm text-ink-3">No piece in stock matches that.</li>}
      </ul>
      {list.loadMoreError && <ReadError label="pieces in stock" message={list.loadMoreError.message} code={list.loadMoreError.code} onRetry={list.loadMore} />}
      {list.loadingMore && <p className="mt-3 text-sm text-ink-3">Loading the pieces…</p>}
      {list.hasMore && !list.loadingMore && !list.loadMoreError && (
        <div className="mt-3">
          <Button onClick={list.loadMore}>Load more</Button>
        </div>
      )}
    </QueryBoundary>
  );
}

function PickerGroup({ items, attachedIds, onToggle }: { items: ShareablePiece[]; attachedIds: readonly string[]; onToggle: (tag: string) => void }) {
  const photos = useQuery(photoLinksQuery(items.flatMap((p) => (p.photoFileId ? [p.photoFileId] : [])), 'thumbnail'));
  const urls = linksById(photos.data);
  return (
    <>
      {items.map((p) => (
        <PickerRow key={p.id} piece={p} photoUrl={p.photoFileId ? urls.get(p.photoFileId) : undefined} attached={attachedIds.includes(p.id)} onToggle={() => onToggle(p.id)} />
      ))}
    </>
  );
}

export function PickerRow({ piece: p, photoUrl, attached, onToggle }: { piece: ShareablePiece; photoUrl: string | undefined; attached: boolean; onToggle: () => void }) {
  return (
    <li>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 py-2">
        <input type="checkbox" className="h-5 w-5" checked={attached} onChange={onToggle} />
        {photoUrl ? <img src={photoUrl} alt="" className="h-10 w-10 rounded object-cover" /> : <span aria-hidden className="h-10 w-10 rounded bg-closed-soft" />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-ink">{p.name}</span>
          <span className="block text-[13px] text-ink-3">
            <span className="font-mono">{p.id}</span>
            {p.purity ? ` · ${p.purity}` : ''}
          </span>
        </span>
        <span className="font-mono text-sm tabular text-ink-2">{p.pureGoldG} g</span>
      </label>
    </li>
  );
}

/** The phone, as one real recipient reads it (EP-34-S6). */
export function PreviewPane({ broadcastId }: { broadcastId: string | null }) {
  const preview = useQuery(previewQuery(broadcastId));
  const p = preview.data;
  return (
    <>
      <PhonePreview
        footer={
          p?.hasPieces && (
            <div className="rounded-lg bg-surface p-2 text-center text-sm shadow-sm">
              <p className="font-semibold text-live">See the pieces</p>
            </div>
          )
        }
      >
        {p?.text ? p.text : <span className="text-ink-4">Your message shows here.</span>}
      </PhonePreview>
      {p && (
        <p className="text-center text-[13px] text-ink-3">
          {'{name}'} shows as their real name{p.reachable > 0 ? `, here ${p.firstName}` : ''}.
        </p>
      )}
      {p?.waitingForApproval && p.text && <p className="text-center text-[13px] font-semibold text-wait">{BROADCAST_MESSAGES.waitingApproval}</p>}
      {preview.status === 'failed' && <ReadError label="preview" message={preview.error?.message ?? 'The preview could not be loaded.'} onRetry={() => void preview.refetch()} />}
    </>
  );
}

/** "Going to N opted-in …" with Send and Later, or the scheduled state with Cancel (EP-34-S7, S10). */
export function SendCard({
  draftId,
  draft,
  scheduledFor,
  onScheduled,
  onNew,
}: {
  draftId: string;
  draft: BroadcastDraft;
  scheduledFor: string | null;
  onScheduled: (at: string | null) => void;
  onNew: () => void;
}) {
  const preview = useQuery(previewQuery(draftId));
  const counts = useQuery(audienceQuery);
  const send = useAction(sendBroadcastAction);
  const schedule = useAction(scheduleBroadcastAction);
  const cancel = useAction(cancelScheduleAction);
  const [laterOpen, setLaterOpen] = useState(false);
  const [when, setWhen] = useState('');
  const reachable = draft.audience === null ? 0 : (counts.data?.audiences.find((a) => a.audience === draft.audience)?.reachable ?? preview.data?.reachable ?? 0);

  if (draft.status === 'scheduled') {
    return (
      <Card className="space-y-3">
        <p className="text-[15px] font-semibold text-ink">{scheduledFor ? `Scheduled for ${fmtAuditTime(scheduledFor)}` : 'This broadcast is scheduled.'}</p>
        <ActionButton
          busy={cancel.busy}
          onClick={async () => {
            const answer = await cancel.run({ broadcastId: draftId });
            if (answer.ok) onScheduled(null);
          }}
        >
          Cancel the schedule
        </ActionButton>
        {cancel.refusal && <Notice tone="stop">{cancel.refusal.message}</Notice>}
        <ActionError refusal={null} maybeNotSaved={cancel.maybeNotSaved} onRetry={() => void cancel.retry()} busy={cancel.busy} />
      </Card>
    );
  }
  if (draft.status !== 'draft') {
    return (
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[15px] font-semibold text-ink">{draft.status === 'sent' ? 'Sent.' : draft.status === 'sending' ? 'Sending now.' : 'This broadcast did not go out.'}</p>
        <Button onClick={onNew}>Start another broadcast</Button>
      </Card>
    );
  }
  const reason =
    draft.audience === null
      ? BROADCAST_MESSAGES.pickAudience
      : draft.template === null
        ? BROADCAST_MESSAGES.writeMessage
        : reachable === 0
          ? BROADCAST_MESSAGES.nobodyOptedIn
          : undefined;
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-[15px] font-semibold text-ink">{draft.audience === null ? BROADCAST_MESSAGES.pickAudience : goingToLine(draft.audience, reachable)}</p>
        <div className="flex flex-wrap items-start gap-2">
          <ActionButton
            variant="primary"
            busy={send.busy}
            disabledReason={reason}
            onClick={() => void send.run({ broadcastId: draftId, version: draft.version })}
          >
            Send
          </ActionButton>
          <ActionButton busy={schedule.busy} disabledReason={reason} aria-expanded={laterOpen} onClick={() => setLaterOpen(!laterOpen)}>
            Later
          </ActionButton>
        </div>
      </div>
      {send.refusal && <Notice tone="stop">{send.refusal.message}</Notice>}
      <ActionError refusal={null} maybeNotSaved={send.maybeNotSaved} onRetry={() => void send.retry()} busy={send.busy} />
      {laterOpen && (
        <div className="flex flex-wrap items-end gap-3 border-t border-line pt-3">
          <Field label="Send on (shop time, Asia/Kolkata)" hint="Between 21:00 and 09:00 it goes at 09:00.">
            <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
          </Field>
          <ActionButton
            variant="primary"
            busy={schedule.busy}
            disabledReason={when ? undefined : BROADCAST_MESSAGES.pickTime}
            onClick={async () => {
              const answer = await schedule.run({ broadcastId: draftId, version: draft.version, sendAt: when });
              if (answer.ok) {
                onScheduled(answer.data.scheduledFor);
                setLaterOpen(false);
              }
            }}
          >
            Schedule it
          </ActionButton>
        </div>
      )}
      {schedule.refusal && <Notice tone="stop">{schedule.refusal.message}</Notice>}
      <ActionError refusal={null} maybeNotSaved={schedule.maybeNotSaved} onRetry={() => void schedule.retry()} busy={schedule.busy} />
    </Card>
  );
}

/** After a send: delivered, opened, replied, failures and the replies (EP-34-S9, S11). */
export function StatusPanel({ broadcastId }: { broadcastId: string }) {
  const { go } = useNavigation();
  const status = useQuery(statusQuery(broadcastId));
  const s = status.data;
  const failed = s ? failedLine(s.failed) : null;
  return (
    <Card>
      <SectionLabel className="mb-3">After you send</SectionLabel>
      <QueryBoundary label="delivery counts" query={status}>
        {s && (
          <div className="space-y-3">
            <p className="text-[15px] font-semibold text-ink">{deliveredLine(s.delivered, s.opened)}</p>
            <p className="text-sm text-ink-2">{repliedLine(s.replied)}</p>
            <p className="text-[13px] text-ink-3">Opened counts customers whose WhatsApp reports that they read it. Some customers turn that off.</p>
            {failed && (
              <div className="text-sm text-stop">
                <p className="font-semibold">{failed}</p>
                <ul>
                  {s.failedReasons.map((r) => (
                    <li key={r.reason}>{failedReasonLine(r)}</li>
                  ))}
                </ul>
              </div>
            )}
            {s.replies.length > 0 && (
              <>
                <ul className="divide-y divide-line">
                  {s.replies.map((r) => (
                    <li key={`${r.customerId}:${r.repliedAt}`} className="flex flex-wrap items-center gap-3 py-2">
                      <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-full bg-gold-soft text-xs font-bold text-gold-ink">
                        {initialsOf(r.customerName)}
                      </span>
                      <span className="min-w-0 flex-1 text-sm">
                        <span className="block font-semibold text-ink">{r.customerName}</span>
                        <span className="block text-[13px] text-ink-3">{fmtAuditTime(r.repliedAt)}</span>
                      </span>
                      {r.leadId && <Button onClick={() => go('lead-review', { leadId: r.leadId as string })}>Open the lead</Button>}
                    </li>
                  ))}
                </ul>
                <Button onClick={() => go('leads', { broadcastId })}>See all replies</Button>
              </>
            )}
          </div>
        )}
      </QueryBoundary>
    </Card>
  );
}
