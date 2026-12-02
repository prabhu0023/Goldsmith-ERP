import { JOB_MESSAGES, karigarDueLabel } from '@goldsmith/shared';
import { ArrowLeft, Check } from 'lucide-react';
import { useState } from 'react';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useSession } from '../../shell/session-context';
import { ActionButton, ActionError, Button, Field, Notice, QueryBoundary, StatusChip, cn } from '../ui';
import { ProblemBanner } from '../problems/ProblemBanner';
import { BenchUpdate } from './BenchUpdate';
import { KarigarRaiseProblem } from './KarigarRaiseProblem';
import {
  acceptMyJob,
  acceptRequest,
  dayMonth,
  handOverMyJob,
  jobLine,
  markMyJobReady,
  type MyJob,
  myJobQuery,
  referenceImageQuery,
  startMyJob,
  toleranceLabel,
} from './karigar-queries';
/** Inputs on the karigar phone: 56 px tall, 15 px text (BR-20-3). */
export const phoneInputCls = 'w-full min-h-14 rounded-lg border border-line-2 bg-surface px-3 text-[15px] text-ink placeholder:text-ink-4 focus:border-gold';
export const phoneTextareaCls = 'w-full min-h-24 rounded-lg border border-line-2 bg-surface px-3 py-2 text-[15px] text-ink placeholder:text-ink-4 focus:border-gold';
export const HANDED_OVER_SENTENCE = 'Sent. The desk will weigh it when it arrives.';
type Step = 'start' | 'ready' | 'handover';
/** "Where is it now?": each rung, the statuses that have reached it, and the step that reaches it. */
export const LADDER: readonly { label: string; reached: readonly MyJob['status'][]; step: Step | null }[] = [
  { label: 'Gold received', reached: ['accepted', 'on_bench', 'ready', 'handed_over'], step: null },
  { label: 'Working on it', reached: ['on_bench', 'ready', 'handed_over'], step: 'start' },
  { label: 'Ready for checking', reached: ['ready', 'handed_over'], step: 'ready' },
  { label: 'Sent to the showroom', reached: ['handed_over'], step: 'handover' },
];
/** The rung the karigar taps next, or -1 when the job is handed over. */
export const nextRung = (status: MyJob['status']): number => LADDER.findIndex((l) => !l.reached.includes(status));
/** The note goes with "Working on it" and "Ready for checking", and with "Send the update" (S10a). */
const takesNote = (status: MyJob['status']): boolean => status === 'accepted' || status === 'on_bench';
/** The job sheet on the karigar phone (EP-20-S3 to S6): what to make, and the next step. */
export function KarigarJobSheet({ jobId, onBack }: { jobId: string; onBack: () => void }) {
  const query = useQuery(myJobQuery(jobId));
  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="flex min-h-14 items-center gap-2 text-[15px] font-semibold text-gold-ink">
        <ArrowLeft size={20} aria-hidden /> My jobs
      </button>
      <QueryBoundary label="job" query={query} size="karigar">
        {query.data && <Sheet key={query.data.job.code} job={query.data.job} />}
      </QueryBoundary>
    </div>
  );
}
function Sheet({ job }: { job: MyJob }) {
  const { shopToday } = useSession();
  const due = karigarDueLabel(job.agreedDate, shopToday());
  const cancelled = job.cancelledAt !== null;
  const blocked = job.stopped || cancelled;
  const [note, setNote] = useState('');
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <span className={cn('text-[15px] font-semibold', due?.late ? 'text-stop' : 'text-ink-3')}>{due?.text ?? 'No date agreed yet'}</span>
        <StatusChip kind="job" value={job.stopped ? 'stopped' : job.status} size="karigar" />
      </div>
      {job.stopped && (
        <>
          <Notice tone="stop" size="karigar">
            {JOB_MESSAGES.stopped}
          </Notice>
          <ProblemBanner targetKind="job" targetId={job.code} />
        </>
      )}
      {cancelled && (
        <Notice tone="stop" size="karigar">
          {JOB_MESSAGES.cancelled}
        </Notice>
      )}
      {job.referenceImageKey && <ReferenceImage fileId={job.referenceImageKey} alt={job.title ?? job.code} />}
      <div>
        <h2 className="text-xl font-semibold text-ink">{job.title ?? 'Job'}</h2>
        <p className="text-[15px] text-ink-3">{[jobLine(job), job.code].filter(Boolean).join(' · ')}</p>
      </div>
      <dl className="divide-y divide-line rounded-xl border border-line bg-surface">
        <div className="p-4">
          <dt className="text-[15px] text-ink-3">Finished piece must weigh</dt>
          <dd className="font-mono text-2xl font-semibold text-ink">{job.targetGrossG} g</dd>
        </div>
        <div className="p-4">
          <dt className="text-[15px] text-ink-3">Gold inside it, after stones</dt>
          <dd className="font-mono text-2xl font-semibold text-ink">{job.targetNetG} g</dd>
        </div>
        <div className="p-4">
          <dt className="text-[15px] text-ink-3">Allowed to be off by</dt>
          <dd className="text-xl font-semibold text-ink">{toleranceLabel(job.toleranceG)}</dd>
        </div>
      </dl>
      {job.brief && (
        <div className="rounded-xl border border-gold/40 bg-gold-soft p-4 text-[15px] text-ink-2">
          <b className="text-ink">Note from the desk:</b> {job.brief}
        </div>
      )}
      {!cancelled && job.status === 'sent' && !job.stopped && <AcceptBox job={job} />}
      {job.status !== 'sent' && <Steps job={job} blocked={blocked} note={note} onNoteSent={() => setNote('')} />}
      {takesNote(job.status) && !blocked && <BenchUpdate job={job} note={note} onNote={setNote} />}
      <KarigarRaiseProblem job={job} />
    </div>
  );
}
/** The reference image through a signed link (EP-09-S9); "See bigger" shows it at full height. */
function ReferenceImage({ fileId, alt }: { fileId: string; alt: string }) {
  const links = useQuery(referenceImageQuery(fileId));
  const [big, setBig] = useState(false);
  const url = links.data?.links[0]?.url;
  return (
    <div>
      <p className="mb-1 text-[15px] font-semibold text-ink-3">What it should look like</p>
      <QueryBoundary label="reference image" query={links} size="karigar">
        {url && (
          <>
            <img src={url} alt={alt} className={cn('w-full rounded-xl border border-line object-cover', big ? 'aspect-auto' : 'aspect-[4/3]')} />
            <button type="button" onClick={() => setBig(!big)} className="mt-1 min-h-14 text-[15px] font-semibold text-gold-ink">
              {big ? 'See smaller' : 'See bigger'}
            </button>
          </>
        )}
      </QueryBoundary>
    </div>
  );
}
/** "Will you make this?" on a sent job (EP-20-S4): the date starts at the desk's due date. */
function AcceptBox({ job }: { job: MyJob }) {
  const [date, setDate] = useState(job.dueDate ?? '');
  const [dateError, setDateError] = useState<string | null>(null);
  const accept = useAction(acceptMyJob);
  const fieldRefusal = accept.refusal?.field === 'confirmedDate' ? accept.refusal.message : null;
  const press = () => {
    const request = acceptRequest(job, date);
    if ('error' in request) {
      setDateError(request.error);
      return;
    }
    setDateError(null);
    void accept.run(request.input);
  };
  return (
    <section aria-label="Will you make this?" className="space-y-3 rounded-xl border border-line bg-surface p-4">
      <h3 className="text-[17px] font-semibold text-ink">Will you make this?</h3>
      <Field label="I will deliver by" error={dateError ?? fieldRefusal ?? undefined} size="karigar">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={phoneInputCls} />
      </Field>
      <ActionError
        refusal={accept.refusal && !fieldRefusal ? accept.refusal : null}
        maybeNotSaved={accept.maybeNotSaved}
        onRetry={() => void accept.retry()}
        busy={accept.busy}
        size="karigar"
      />
      <ActionButton variant="primary" size="lg" block busy={accept.busy} stateSize="karigar" onClick={press}>
        Accept this job
      </ActionButton>
      {job.dueDate && <p className="text-[15px] text-ink-3">The desk asked for {dayMonth(job.dueDate)}.</p>}
    </section>
  );
}
/** "Where is it now?" (EP-20-S5, S6): only the next rung can be pressed; a stopped job none. */
function Steps({ job, blocked, note, onNoteSent }: { job: MyJob; blocked: boolean; note: string; onNoteSent: () => void }) {
  const next = nextRung(job.status);
  const step = next === -1 ? null : LADDER[next].step;
  const start = useAction(startMyJob);
  const ready = useAction(markMyJobReady);
  const handOver = useAction(handOverMyJob);
  const action = step === 'start' ? start : step === 'ready' ? ready : step === 'handover' ? handOver : null;
  const press = async () => {
    const benchNote = note.trim() || undefined;
    const answer =
      step === 'start'
        ? await start.run({ jobId: job.code, version: job.version, benchNote })
        : step === 'ready'
          ? await ready.run({ jobId: job.code, version: job.version, benchNote })
          : step === 'handover'
            ? await handOver.run({ jobId: job.code, version: job.version })
            : null;
    if (answer?.ok && benchNote) onNoteSent();
  };
  return (
    <section aria-label="Where is it now?" className="space-y-3 rounded-xl border border-line bg-surface p-4">
      <h3 className="text-[17px] font-semibold text-ink">Where is it now?</h3>
      <p className="text-[15px] text-ink-3">Tap the next one. The desk sees it at once.</p>
      <ol className="space-y-2">
        {LADDER.map((rung, i) => {
          const reached = rung.reached.includes(job.status);
          const icon = reached ? <Check size={20} className="text-live" aria-hidden /> : undefined;
          return (
            <li key={rung.label}>
              {i === next && action ? (
                <ActionButton
                  variant="primary"
                  size="lg"
                  block
                  className="justify-start"
                  busy={action.busy}
                  disabled={blocked}
                  stateSize="karigar"
                  onClick={() => void press()}
                >
                  {rung.label}
                </ActionButton>
              ) : (
                <Button size="lg" block disabled className="justify-start" icon={icon}>
                  {rung.label}
                </Button>
              )}
            </li>
          );
        })}
      </ol>
      {action && (
        <ActionError refusal={action.refusal} maybeNotSaved={action.maybeNotSaved} onRetry={() => void action.retry()} busy={action.busy} size="karigar" />
      )}
      {job.status === 'handed_over' && (
        <Notice tone="live" size="karigar">
          {HANDED_OVER_SENTENCE}
        </Notice>
      )}
    </section>
  );
}
