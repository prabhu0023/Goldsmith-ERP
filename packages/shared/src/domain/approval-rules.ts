/**
 * On approval (jewellery sent to a customer to look at, then sold or returned): the line statuses and
 * their words, the sentences, the return weight comparison, the memo state and its label, the memo
 * totals and the steps the lead screens show. Pure, no I/O: the api is the authority and the web
 * uses the same rules for instant feedback.
 *
 * A memo (`approvals`) has one line per piece. A line is `out` (with the customer), `held` (it came
 * back at a different weight and waits for the owner), `returned` (back in the store) or `sold`
 * (billed through the stock-out). Weights are integer units of 0.0001 g. No money anywhere.
 */
import type { JourneyStep } from './lead-journey.js';
import { withinCeiling } from './scale-registry.js';

export const APPROVAL_LINE_STATUSES = ['out', 'held', 'returned', 'sold'] as const;
export type ApprovalLineStatus = (typeof APPROVAL_LINE_STATUSES)[number];
export const APPROVAL_LINE_WORDS: Record<ApprovalLineStatus, string> = {
  out: 'Out with the customer',
  held: 'Weight differs · waiting for the owner',
  returned: 'Returned to the store',
  sold: 'Sold',
};
/** One more notice goes to the owner this long after a returned piece was held for a weight difference. */
export const APPROVAL_RETURN_REMINDER_MINUTES = 60;

/** The memo code prefix for a shop date "2026-12-14": "APR-2026" (the code is `APR-2026-001`). */
export function approvalCodePrefix(shopDate: string): string {
  const m = /^(\d{4})-\d{2}-\d{2}$/.exec(shopDate);
  if (!m) throw new Error(`Not a date (YYYY-MM-DD): ${JSON.stringify(shopDate)}`);
  return `APR-${m[1]}`;
}

export const APPROVAL_MESSAGES = {
  noPieces: 'Add the pieces that are going out.',
  pickCustomer: 'Pick the customer these pieces are going to.',
  dueDate: 'Pick the date the pieces are due back.',
  notInStock: (tag: string) => `${tag} is not in stock, so it cannot go out on approval.`,
  alreadyOnApproval: (tag: string, code: string) => `${tag} is already on approval (${code}).`,
  onApproval: (tag: string, code: string) => `${tag} is on approval (${code}). Sell it from the memo.`,
  weightsLocked: (tag: string) => `${tag} is on approval. Its weights are locked until it comes back.`,
  notOnMemo: (tag: string) => `${tag} is not out on this memo.`,
  settled: (tag: string) => `${tag} is already settled on this memo.`,
  heldWaiting: (tag: string) => `${tag} came back at a different weight and is waiting for the owner.`,
  notHeld: (tag: string) => `${tag} is not waiting for a decision.`,
  weightEnter: 'Enter the weight you read on the scale.',
  weightFormat: 'Weights have at most four decimals, for example 12.3450.',
  decisionNote: 'Say why, in at least 3 characters.',
  memoAndLead: 'A memo sale cannot also be for a lead.',
  customerMismatch: 'This sale goes to the customer on the memo.',
} as const;

export interface ReturnWeightInput {
  /** The gross weight on the tag, units of 0.0001 g. */
  tagGrossUnits: number;
  /** The gross weight read at the counter when the piece came back. */
  weighedGrossUnits: number;
  /** Smallest step of the scale the staff weighed on. */
  returnReadabilityUnits: number;
  /** Smallest step of the scale the piece was tagged on; null when the tag has no scale. */
  tagReadabilityUnits: number | null;
}
export interface ReturnWeightOutcome {
  matches: boolean;
  /** Weighed minus tag, signed, in units. */
  gapUnits: number;
  /** The ceiling: half a step per weighing, so the sum of the two readabilities. */
  halfSteps: number;
}
/**
 * The parcel gate's rule ("half a step per weighing", `withinCeiling`) for a returned piece: the two
 * weighings (the tag's and this one) may differ by half of each scale's smallest step. A gap of 0
 * always matches.
 */
export function compareReturnWeight(i: ReturnWeightInput): ReturnWeightOutcome {
  const gapUnits = i.weighedGrossUnits - i.tagGrossUnits;
  const halfSteps = i.returnReadabilityUnits + (i.tagReadabilityUnits ?? 0);
  return { matches: gapUnits === 0 || withinCeiling(gapUnits, halfSteps), gapUnits, halfSteps };
}

export type ApprovalStateName = 'out' | 'overdue' | 'partly_settled' | 'closed';
export interface ApprovalStateInput {
  /** Shop date YYYY-MM-DD the pieces are due back. */
  dueDate: string;
  /** Shop date YYYY-MM-DD now. */
  today: string;
  lines: readonly ApprovalLineStatus[];
}
export interface ApprovalStateOutcome {
  state: ApprovalStateName;
  /** Whole days from today to the due date; negative when over. */
  daysLeft: number;
  /** Some lines are settled and some are still out or held. */
  partly: boolean;
  label: string;
}
const DAY_MS = 86_400_000;
function dayNumber(date: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) throw new Error(`Not a date (YYYY-MM-DD): ${JSON.stringify(date)}`);
  return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS);
}
const days = (n: number): string => `${n} ${n === 1 ? 'day' : 'days'}`;
/**
 * The state of a memo and the words for it. Overdue only while a line is out or held, and it wins over
 * partly settled. A memo with no open line is closed.
 */
export function approvalState(i: ApprovalStateInput): ApprovalStateOutcome {
  const daysLeft = dayNumber(i.dueDate) - dayNumber(i.today);
  const open = i.lines.filter((s) => s === 'out' || s === 'held').length;
  const partly = open > 0 && open < i.lines.length;
  if (open === 0) return { state: 'closed', daysLeft, partly: false, label: 'Closed' };
  if (daysLeft < 0) return { state: 'overdue', daysLeft, partly, label: `OVERDUE · ${days(-daysLeft)} over` };
  const left = daysLeft === 0 ? 'due today' : `${days(daysLeft)} left`;
  return partly
    ? { state: 'partly_settled', daysLeft, partly, label: `Partly settled · ${left}` }
    : { state: 'out', daysLeft, partly, label: `Out · ${left}` };
}

export interface MemoLineWeights {
  grossUnits: number;
  stoneUnits: number;
}
/** The one-row totals strip of a memo: integer sums of gross, stone and net (gross minus stone) units. */
export function memoTotals(lines: readonly MemoLineWeights[]): { grossUnits: number; stoneUnits: number; netUnits: number } {
  const grossUnits = lines.reduce((sum, l) => sum + l.grossUnits, 0);
  const stoneUnits = lines.reduce((sum, l) => sum + l.stoneUnits, 0);
  return { grossUnits, stoneUnits, netUnits: grossUnits - stoneUnits };
}

export interface ApprovalMemoStepsInput {
  code: string;
  /** ISO time the memo was made. */
  createdAt: string;
  lines: { total: number; settled: number };
  /** ISO time the memo closed; null while a line is out or held. */
  closedAt: string | null;
}
/** The memo as steps for the lead screens: sent on approval, pieces coming back, closed. The first step not done is "now". */
export function approvalMemoSteps(i: ApprovalMemoStepsInput): JourneyStep[] {
  const settledAll = i.lines.total > 0 && i.lines.settled >= i.lines.total;
  const closed = i.closedAt !== null;
  const steps: JourneyStep[] = [
    { key: 'approval_sent', label: 'Sent on approval', state: 'done', at: i.createdAt, note: i.code },
    {
      key: 'approval_returning',
      label: `Pieces coming back (${i.lines.settled} of ${i.lines.total} settled)`,
      state: settledAll ? 'done' : 'todo',
      at: null,
      note: null,
    },
    { key: 'approval_closed', label: 'Closed', state: closed ? 'done' : 'todo', at: i.closedAt, note: null },
  ];
  const firstTodo = steps.findIndex((s) => s.state === 'todo');
  return firstTodo === -1 ? steps : steps.map((s, n) => (n === firstTodo ? { ...s, state: 'now' as const } : s));
}
