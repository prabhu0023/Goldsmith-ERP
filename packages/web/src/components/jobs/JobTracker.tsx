import { useState } from 'react';
import type { ActionDef } from '../../query/action-controller';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { KarigarPicker } from '../people/KarigarPicker';
import { ActionButton, ActionError, Button, Card, Field, Input, Notice, PageHeader, QueryBoundary, SectionLabel, cn } from '../ui';
import { acceptJob, cancelJob, days, handOverJob, jobTrackerQuery, markJobReady, shopDateLabel, startJob } from './job-queries';
import type { TrackerCard } from './job-queries';
type LaneId = 'sent' | 'accepted' | 'on_bench' | 'ready';

/** The server's stopped sentence; a stopped card's step buttons stay disabled with it. */
const STOPPED_REASON = 'This job is stopped. Only the owner can start it again.';
/** The lane names of docs/ux/mockups/12-state-lifecycles.svg. */
export const LANES: readonly { id: LaneId; label: string }[] = [
  { id: 'sent', label: 'Sent' },
  { id: 'accepted', label: 'Accepted' },
  { id: 'on_bench', label: 'On the bench' },
  { id: 'ready', label: 'Ready' },
];
/** "Mahesh Soni · 3 days over" for a late job, the karigar's name alone otherwise. */
export const cardKarigarLine = (c: Pick<TrackerCard, 'karigar' | 'overdueDays'>): string =>
  c.overdueDays > 0 ? `${c.karigar.name} · ${days(c.overdueDays)} over` : c.karigar.name;
/** Whether the tracker lists a job: it is open (not handed over, not cancelled). */
export const isOpenJob = (t: { overdue: readonly { id: string }[]; lanes: Record<string, readonly { id: string }[]> }, id: string): boolean =>
  [...t.overdue, ...Object.values(t.lanes).flat()].some((c) => c.id === id);
/**
 * The job tracker (EP-19-S8): open jobs in their status lanes, and the late ones again in the
 * Overdue lane, worst first. Staff and the owner record the karigar's steps (decision 3b); only a
 * job still in Sent can be cancelled (decision 2a).
 */
export function JobTracker() {
  const { go, route } = useNavigation();
  // A lead's "Open job" names the job to show (route param `jobId`).
  const focus = route.params?.jobId ?? null;
  const [karigarId, setKarigarId] = useState('');
  const tracker = useQuery(jobTrackerQuery(karigarId || undefined));
  const t = tracker.data;
  return (
    <div>
      <PageHeader
        title="Karigar jobs"
        subtitle="Every open job by where it is. A job past its agreed date also shows under Overdue."
        actions={
          <Button variant="primary" onClick={() => go('order-copy')}>
            New order copy
          </Button>
        }
      />
      <Card className="mb-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[16rem]">
            <KarigarPicker label="Show one karigar" value={karigarId} onChange={setKarigarId} />
          </div>
          {karigarId && <Button onClick={() => setKarigarId('')}>Show every karigar</Button>}
        </div>
      </Card>
      <QueryBoundary label="job tracker" query={tracker}>
        {t && (
          <div className="space-y-4">
            {focus && !isOpenJob(t, focus) && (
              <Notice tone="wait">{focus} is not an open job any more: it was handed over or cancelled.</Notice>
            )}
            {t.total === 0 && (
              <Card>
                <p className="text-[15px] text-ink-2">{karigarId ? 'No open jobs for this karigar.' : 'No open jobs.'}</p>
              </Card>
            )}
            <Lane label="Overdue" cards={t.overdue} late focus={focus} />
            <div className="grid gap-4 lg:grid-cols-4">
              {LANES.map((lane) => (
                <Lane key={lane.id} label={lane.label} cards={t.lanes[lane.id]} focus={focus} />
              ))}
            </div>
          </div>
        )}
      </QueryBoundary>
    </div>
  );
}
function Lane({ label, cards, late = false, focus }: { label: string; cards: readonly TrackerCard[]; late?: boolean; focus: string | null }) {
  return (
    <section aria-label={label}>
      <SectionLabel className="mb-2">
        {label} · {cards.length}
      </SectionLabel>
      {cards.length === 0 ? (
        <p className="text-sm text-ink-3">{late ? 'Nothing past its agreed date.' : 'None.'}</p>
      ) : (
        <ul className={late ? 'grid gap-3 md:grid-cols-2 lg:grid-cols-4' : 'space-y-3'}>
          {cards.map((c) => (
            <li key={c.id}>
              <JobCard card={c} withActions={!late} focused={c.id === focus} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
function JobCard({ card, withActions, focused }: { card: TrackerCard; withActions: boolean; focused: boolean }) {
  const { go } = useNavigation();
  const { can } = useSession();
  return (
    <Card className={cn(card.overdueDays > 0 ? 'space-y-2 border-l-4 border-l-wait' : 'space-y-2', focused && 'ring-2 ring-gold')}>
      <p className="text-[15px] font-semibold text-ink">
        {card.title ?? 'Job'}
        {card.qty !== null && <span className="font-normal text-ink-3"> × {card.qty}</span>}
      </p>
      <p className="font-mono text-sm text-ink-3">{card.id}</p>
      <p className="text-sm text-ink-2">{cardKarigarLine(card)}</p>
      {card.leadId && (
        <p className="text-sm text-ink-3">
          From lead{' '}
          {can('listLeads') ? (
            <button type="button" className="font-mono font-semibold text-ink underline" onClick={() => go('leads', { leadId: card.leadId as string })}>
              {card.leadId}
            </button>
          ) : (
            <span className="font-mono">{card.leadId}</span>
          )}
        </p>
      )}
      <p className="text-sm text-ink-3">{card.agreedDate ? `Agreed ${shopDateLabel(card.agreedDate)}` : 'No date agreed yet'}</p>
      {card.stopped && <p className="text-sm font-semibold text-stop">Stopped. Only the owner can start it again.</p>}
      {withActions && <CardActions card={card} />}
    </Card>
  );
}
function CardActions({ card }: { card: TrackerCard }) {
  if (card.status === 'sent') return <SentActions card={card} />;
  if (card.status === 'accepted') return <MoveAction card={card} action={startJob} label="On the bench" />;
  if (card.status === 'on_bench') return <MoveAction card={card} action={markJobReady} label="Ready" />;
  return <MoveAction card={card} action={handOverJob} label="Handed over" />;
}
/** Sent: record the karigar's acceptance with the date they confirm, or cancel (decision 2a). */
function SentActions({ card }: { card: TrackerCard }) {
  const [date, setDate] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const accept = useAction(acceptJob);
  const cancel = useAction(cancelJob);
  return (
    <div className="space-y-2 border-t border-line pt-2">
      <Field label="Date the karigar confirms" error={accept.refusal?.field === 'confirmedDate' ? accept.refusal.message : undefined}>
        <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <ActionError
        refusal={accept.refusal && accept.refusal.field !== 'confirmedDate' ? accept.refusal : null}
        maybeNotSaved={accept.maybeNotSaved}
        onRetry={() => void accept.retry()}
        busy={accept.busy}
      />
      <ActionButton
        size="sm"
        busy={accept.busy}
        disabledReason={card.stopped ? STOPPED_REASON : date ? undefined : 'Pick the date the karigar confirms.'}
        onClick={() => void accept.run({ jobId: card.id, version: card.version, confirmedDate: date })}
      >
        Accepted, date set
      </ActionButton>
      {cancelling ? (
        <div className="space-y-2">
          <Field label="Why it is cancelled" error={cancel.refusal?.field === 'reason' ? cancel.refusal.message : undefined}>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} autoComplete="off" />
          </Field>
          <ActionError
            refusal={cancel.refusal && cancel.refusal.field !== 'reason' ? cancel.refusal : null}
            maybeNotSaved={cancel.maybeNotSaved}
            onRetry={() => void cancel.retry()}
            busy={cancel.busy}
          />
          <ActionButton
            size="sm"
            variant="danger"
            busy={cancel.busy}
            disabledReason={reason.trim().length >= 3 ? undefined : 'Give the reason in at least 3 characters.'}
            onClick={() => void cancel.run({ jobId: card.id, version: card.version, reason: reason.trim() })}
          >
            Cancel and return the gold
          </ActionButton>
        </div>
      ) : (
        <Button size="sm" variant="ghost" onClick={() => setCancelling(true)}>
          Cancel
        </Button>
      )}
    </div>
  );
}
/**
 * Accepted -> On the bench, On the bench -> Ready, Ready -> Handed over (the parcel is made),
 * recorded by whoever presses (decision 3b, EP-20 user answer 3).
 */
function MoveAction<R>({ card, action, label }: { card: TrackerCard; action: ActionDef<{ jobId: string; version: number }, R>; label: string }) {
  const move = useAction(action);
  return (
    <div className="space-y-2 border-t border-line pt-2">
      <ActionError refusal={move.refusal} maybeNotSaved={move.maybeNotSaved} onRetry={() => void move.retry()} busy={move.busy} />
      <ActionButton
        size="sm"
        busy={move.busy}
        disabledReason={card.stopped ? STOPPED_REASON : undefined}
        onClick={() => void move.run({ jobId: card.id, version: card.version })}
      >
        {label}
      </ActionButton>
    </div>
  );
}
