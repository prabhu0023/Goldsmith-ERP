/**
 * The journey of one lead line, as steps (lead-tracking view). A line made as a work order runs
 * sent, accepted, on the bench, ready, handed over, parcel checked in, in stock, sold; a line
 * linked to a piece runs linked, in stock, sold. Each step is done, now (the first one not done),
 * todo, or stopped (a cancelled or stopped job, a scrapped piece). Pure: the api gathers the
 * facts from the job, its parcel and its pieces and this decides the states, so the lead drawer
 * and the convert screen show the same thing. No money, customer or weight field.
 */
export type JourneyState = 'done' | 'now' | 'todo' | 'stopped';

export interface JourneyStep {
  key: string;
  label: string;
  state: JourneyState;
  /** ISO time the step happened; null when it has not, or when the time was not stored. */
  at: string | null;
  /** A short extra, e.g. "Agreed 28 Nov", "PR-0042 · Tagging", "2 of 3 pieces". */
  note: string | null;
}

/** What the api read about a work order (a make line). Times are ISO strings. */
export interface WorkOrderFacts {
  status: 'sent' | 'accepted' | 'on_bench' | 'ready' | 'handed_over';
  stopped: boolean;
  cancelledAt: string | null;
  sentAt: string | null;
  acceptedAt: string | null;
  /** Shop date YYYY-MM-DD: the confirmed date, else the due date. */
  agreedDate: string | null;
  onBenchAt: string | null;
  readyAt: string | null;
  handedOverAt: string | null;
  parcel: { code: string; stage: 1 | 2 | 3; status: 'open' | 'stopped' | 'released'; releasedAt: string | null } | null;
  pieces: { total: number; inStock: number; sold: number; firstInStockAt: string | null; lastSoldAt: string | null };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A shop date "2026-11-28" as "28 Nov 2026", with no time zone in between. */
export function journeyDateLabel(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : date;
}

const STAGE_WORDS = { 1: 'Weighing', 2: 'Tagging', 3: 'Matching' } as const;
const RANK = { sent: 0, accepted: 1, on_bench: 2, ready: 3, handed_over: 4 } as const;

/** Mark the first step that is todo as "now"; later ones stay todo. A stopped step stays stopped and ends the run. */
function markNow(steps: JourneyStep[]): JourneyStep[] {
  const firstTodo = steps.findIndex((s) => s.state === 'todo');
  const stoppedAt = steps.findIndex((s) => s.state === 'stopped');
  if (stoppedAt !== -1 || firstTodo === -1) return steps;
  return steps.map((s, i) => (i === firstTodo ? { ...s, state: 'now' as const } : s));
}

const step = (key: string, label: string, done: boolean, at: string | null, note: string | null = null): JourneyStep => ({
  key,
  label,
  state: done ? 'done' : 'todo',
  at: done ? at : null,
  note,
});

/** The steps of a work order. A cancelled job ends at "Cancelled"; a stopped job or parcel stops at its current step. */
export function workOrderSteps(f: WorkOrderFacts): JourneyStep[] {
  const rank = RANK[f.status];
  const sent = step('sent', 'Sent to karigar', true, f.sentAt);
  if (f.cancelledAt !== null) {
    return [sent, { key: 'cancelled', label: 'Cancelled', state: 'stopped', at: f.cancelledAt, note: 'The gold went back to the owner.' }];
  }
  const parcelDone = f.parcel?.status === 'released';
  const steps: JourneyStep[] = [
    sent,
    step('accepted', 'Accepted', rank >= 1, f.acceptedAt, f.agreedDate ? `Agreed ${journeyDateLabel(f.agreedDate)}` : null),
    step('on_bench', 'On the bench', rank >= 2, f.onBenchAt),
    step('ready', 'Ready', rank >= 3, f.readyAt),
    step('handed_over', 'Handed over', rank >= 4, f.handedOverAt, f.parcel ? `Parcel ${f.parcel.code}` : null),
    step(
      'parcel',
      'Parcel checked',
      parcelDone,
      f.parcel?.releasedAt ?? null,
      f.parcel && !parcelDone ? `${f.parcel.code} · ${f.parcel.status === 'stopped' ? 'Stopped' : STAGE_WORDS[f.parcel.stage]}` : null,
    ),
    step('in_stock', 'In stock', f.pieces.inStock + f.pieces.sold > 0, f.pieces.firstInStockAt, f.pieces.total > 0 ? `${f.pieces.inStock + f.pieces.sold} of ${f.pieces.total} pieces` : null),
    step('sold', 'Sold', f.pieces.total > 0 && f.pieces.sold === f.pieces.total, f.pieces.lastSoldAt, f.pieces.total > 0 ? `${f.pieces.sold} of ${f.pieces.total} pieces` : null),
  ];
  const marked = markNow(steps);
  // A stopped job, or a stopped parcel, stops at the step it is on.
  const stopHere = f.stopped || f.parcel?.status === 'stopped';
  if (!stopHere) return marked;
  return marked.map((s) => (s.state === 'now' ? { ...s, state: 'stopped' as const, note: f.stopped ? 'Stopped. Only the owner can start it again.' : s.note } : s));
}

/** What the api read about a line linked to a piece in stock. */
export interface StockLineFacts {
  routedAt: string | null;
  tagNo: string;
  status: 'draft' | 'with_owner' | 'stopped' | 'in_stock' | 'on_approval' | 'billed' | 'scrapped';
  soldAt: string | null;
}

/** The steps of a stock line: linked, in stock, sold. A scrapped piece stops the run. */
export function stockLineSteps(f: StockLineFacts): JourneyStep[] {
  const linked = step('linked', 'Linked from stock', true, f.routedAt, f.tagNo);
  if (f.status === 'scrapped') return [linked, { key: 'scrapped', label: 'Scrapped', state: 'stopped', at: null, note: f.tagNo }];
  const available = f.status === 'in_stock' || f.status === 'billed';
  return markNow([linked, step('in_stock', 'In stock', available, null), step('sold', 'Sold', f.status === 'billed', f.soldAt)]);
}
