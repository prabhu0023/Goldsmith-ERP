/**
 * Karigar job rules (EP-19): the sentences the job operations answer with, the suggested gold
 * hint, the settlement figures and the state order. Weights are integers of 0.0001 g and the
 * allowance is whole basis points (70 = 0.7%); every figure is computed in integers.
 */
import type { JobStatus } from '../types/jewellery.js';
import { DomainError } from './domain-error.js';
import { shopDateTime, shopDaysBetween } from './shop-time.js';

/** The five job states, in order. A cancelled job keeps its state and has `cancelledAt` set. */
export const JOB_STATUSES = ['sent', 'accepted', 'on_bench', 'ready', 'handed_over'] as const satisfies readonly JobStatus[];

/** The sentences the job operations answer with. */
export const JOB_MESSAGES = {
  // Create (ported from the prototype OrderCopyBuilder and transitions.ts).
  titleRequired: 'Say what the piece is.',
  briefRequired: 'Write the brief the karigar will read.',
  qtyRequired: 'How many pieces? Enter a whole number.',
  targetGrossRequired: 'Enter the weight the finished piece should have.',
  targetNetRequired: 'Enter the gold inside the finished piece, after stones, in grams.',
  netAboveGross: 'The gold inside cannot be more than the whole piece.',
  pickKarigar: 'Pick who makes it.',
  goldNegative: 'Gold issued cannot be negative.',
  dueDatePast: 'Pick a due date from today on.',
  // State order (ported from transitions.ts).
  alreadyAccepted: 'This job has already been accepted.',
  acceptFirst: 'Accept the job first.',
  workFirst: 'Mark it as being worked on first.',
  readyFirst: 'Mark the job ready before handing it over.',
  stopped: 'This job is stopped. Only the owner can start it again.',
  confirmedDatePast: 'Pick a date from today on.',
  cancelled: 'This job was cancelled.',
  // Cancel and settle (decision 2a, G23).
  alreadyCancelled: 'This job is already cancelled.',
  cancelHandedOver: 'A job that has been handed over cannot be cancelled.',
  cancelAccepted: 'A job the karigar has accepted cannot be cancelled.',
  alreadySettled: 'This job is already settled.',
  // Karigar portal (EP-20).
  handedOver: 'This job has already been handed over.',
  parcelHasTaggedPieces: 'This parcel has pieces past tagging, so it cannot be weighed again.',
} as const;

/** "<design> still has pieces in stock." for a reorder of a design that is not sold out. */
export const notSoldOutMessage = (designName: string): string => `${designName} still has pieces in stock.`;

const toBig = (n: number, what: string): bigint => {
  if (!Number.isSafeInteger(n)) throw new RangeError(`${what} must be a whole number: ${n}`);
  return BigInt(n);
};

const toSafe = (n: bigint, what: string): number => {
  const out = Number(n);
  if (!Number.isSafeInteger(out)) throw new RangeError(`${what} is too large: ${n}`);
  return out;
};

/**
 * The gold to suggest for a job (EP-19-S4): qty × target gross × (10,000 + bp) ÷ 10,000, rounded
 * half up to one unit. 2 × 800,000 at 70 bp is 1,611,200 (161.1200 g).
 */
export function suggestedGoldUnits(qty: number, grossUnits: number, bp: number): number {
  const numerator = toBig(qty, 'qty') * toBig(grossUnits, 'gross') * (10_000n + toBig(bp, 'allowance'));
  if (numerator < 0n) throw new RangeError('A suggestion needs a quantity, weight and allowance of zero or more');
  return toSafe((2n * numerator + 10_000n) / 20_000n, 'Suggested gold');
}

/** The loss a job may have (EP-19-S12): net issued × bp ÷ 10,000, rounded down to one unit. */
export function allowedLossUnits(netIssuedUnits: number, bp: number): number {
  const product = toBig(netIssuedUnits, 'net issued') * toBig(bp, 'allowance');
  const q = product / 10_000n;
  // BigInt division truncates toward zero; round down for a negative product too.
  return toSafe(product < 0n && q * 10_000n !== product ? q - 1n : q, 'Allowed loss');
}

export interface SettlementInput {
  issuedUnits: number;
  /** Gold returned to the pool for the job before release (sum of `returned` entries). */
  returnedUnits: number;
  /** Net (gross less stone) of the job's pieces in the released parcel. */
  netReturnedUnits: number;
  allowanceBp: number;
}

export interface SettlementFigures {
  /** Issued − earlier returns − net returned; zero or negative is possible. */
  lossUnits: number;
  allowedLossUnits: number;
  /** A loss above the allowance; a negative loss is never flagged. */
  flagged: boolean;
}

/** The settlement of one job (reconciliation B, decision 4a). */
export function settlementFigures({ issuedUnits, returnedUnits, netReturnedUnits, allowanceBp }: SettlementInput): SettlementFigures {
  const netIssued = toSafe(toBig(issuedUnits, 'issued') - toBig(returnedUnits, 'returned'), 'Net issued');
  const lossUnits = toSafe(BigInt(netIssued) - toBig(netReturnedUnits, 'net returned'), 'Loss');
  const allowed = allowedLossUnits(netIssued, allowanceBp);
  return { lossUnits, allowedLossUnits: allowed, flagged: lossUnits > 0 && lossUnits > allowed };
}

/** The state after `status`, or null after handed over. */
export function nextJobStatus(status: JobStatus): JobStatus | null {
  const i = JOB_STATUSES.indexOf(status);
  return i >= 0 && i < JOB_STATUSES.length - 1 ? JOB_STATUSES[i + 1] : null;
}

/** The refusal for moving a job out of the wrong state into `to`. */
const ORDER_REFUSALS: Record<Exclude<JobStatus, 'sent'>, string> = {
  accepted: JOB_MESSAGES.alreadyAccepted,
  on_bench: JOB_MESSAGES.acceptFirst,
  ready: JOB_MESSAGES.workFirst,
  handed_over: JOB_MESSAGES.readyFirst,
};

export interface TransitionJob {
  status: JobStatus;
  stopped: boolean;
  cancelledAt: unknown;
}

/**
 * Refuse a move that breaks the state order (EP-19-S6): a cancelled job cannot move, a stopped
 * job stays still until the owner clears the problem, and each state follows only the one before.
 */
export function assertTransition(job: TransitionJob, to: JobStatus): void {
  if (to === 'sent') throw new Error('A job is sent when it is created; no move leads back to sent');
  if (job.cancelledAt !== null && job.cancelledAt !== undefined) throw new DomainError(JOB_MESSAGES.cancelled);
  if (job.stopped) throw new DomainError(JOB_MESSAGES.stopped);
  if (nextJobStatus(job.status) !== to) throw new DomainError(ORDER_REFUSALS[to]);
}
/** Which hand-over a job takes: a new parcel, or the reset of the parcel the owner sent back (S7). */
export type HandOverPath = 'new_parcel' | 'reset';
/**
 * Refuse a hand-over the state order does not allow (EP-20-S6, S7): a cancelled or stopped job
 * cannot be handed over; a job whose parcel the owner sent back (`parcelResolution` 'sent_back')
 * goes back in the same parcel, from `on_bench` or after the karigar marked it `ready` again; any
 * other `ready` job makes a new parcel; anything else is told to mark the job ready first.
 */
export function assertHandOver(job: TransitionJob, parcelResolution: string | null): HandOverPath {
  if (job.cancelledAt !== null && job.cancelledAt !== undefined) throw new DomainError(JOB_MESSAGES.cancelled);
  if (job.stopped) throw new DomainError(JOB_MESSAGES.stopped);
  if ((job.status === 'on_bench' || job.status === 'ready') && parcelResolution === 'sent_back') return 'reset';
  if (job.status === 'ready') return 'new_parcel';
  throw new DomainError(JOB_MESSAGES.readyFirst);
}
export interface DueLabel {
  text: string;
  late: boolean;
  /** Shop days from today to the agreed date; negative when late. */
  days: number;
}
/**
 * The due line on a karigar's job card (EP-20-S3, S11): "Due today", "Due in 9 days", or
 * "3 days late". Both dates are shop dates (YYYY-MM-DD); null when the job has no agreed date.
 */
export function karigarDueLabel(agreedDate: string | null, today: string): DueLabel | null {
  if (agreedDate === null) return null;
  const days = shopDaysBetween(shopDateTime(agreedDate, 12, 0), shopDateTime(today, 12, 0));
  if (days === 0) return { text: 'Due today', late: false, days };
  if (days > 0) return { text: `Due in ${days} day${days === 1 ? '' : 's'}`, late: false, days };
  return { text: `${-days} day${days === -1 ? '' : 's'} late`, late: true, days };
}
