/**
 * The owner's Decisions home (EP-32): the card kinds and routes, the header and date lines, the
 * text of every card and block, and the averages, so the server builds the cards and every screen
 * says the same thing. Weights arrive as integer units of 0.0001 g and leave as four-decimal gram
 * text (`unitsToGrams`) or whole mg (`mgText`); no amount is read or shown. Times are Asia/Kolkata.
 */
import type { EditableField } from '../types/jewellery.js';
import { EDIT_FIELD_WORDS } from './edits.js';
import { journeyDateLabel } from './lead-journey.js';
import { mgText } from './match-gate.js';
import { type ProblemCardInput, problemCardTitle, problemRaisedLine } from './problems.js';
import { formatShopTime } from './shop-time.js';
import { unitsToGrams } from './weights.js';

/** The card kinds of the queue (S1 AC2). */
export const OWNER_QUEUE_KINDS = ['parcel_mismatch', 'problem', 'edits', 'scrap', 'late_leads', 'overdue_jobs', 'approval_return', 'approval_overdue'] as const;
export type OwnerQueueKind = (typeof OWNER_QUEUE_KINDS)[number];
/** "Nothing moves until you answer" and "Running late". */
export const OWNER_QUEUE_BLOCKS = ['blocking', 'late'] as const;
export type OwnerQueueBlock = (typeof OWNER_QUEUE_BLOCKS)[number];
/** The screens a queue card can open (S1 AC2). */
export const OWNER_ACTION_ROUTES = ['parcel-clear', 'edit-apply', 'scrap-decision', 'leads', 'karigars', 'job-tracker', 'stock', 'approval-memo', 'on-approval'] as const;
export type OwnerActionRoute = (typeof OWNER_ACTION_ROUTES)[number];
/** How many proposals or scrap requests a card names before "and N more" (S5 AC2). */
export const EDITS_CARD_NAMED = 3;
/** The ageing card's buttons open these routes (S11); each shows only once its route is wired. */
export const AGEING_PUSH_ROUTE = 'broadcast';
export const AGEING_MELT_ROUTE = 'scrap-decision';
export const AGEING_PUSH_LABEL = 'Push on WhatsApp';
export const AGEING_MELT_LABEL = 'Melt and remake';

export const DECISIONS_PAGE_LINE = 'Only what nobody else may do. A parcel that matches never appears on this screen.';
export const WENT_THROUGH_NOTE =
  'This block should be the long one. If it is ever short while the first block is long, something upstream is wrong, not your rule.';
export const EDITS_CARD_NOTE = 'You read the change, a token comes to your WhatsApp, and you apply it. Staff never touch the field.';
export const SCRAP_CARD_NOTE = 'Marking it scrap closes the piece and puts its gold back in the metal pool to issue again.';
/** The same note while the shop's metal pool is switched off: no gold is booked anywhere. */
export const SCRAP_CARD_NOTE_NO_POOL = 'Marking it scrap closes the piece for good.';
export const MISMATCH_STAFF_NOTE = 'Staff cannot release this one, only you can.';

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
/** Whole numbers as words from zero to ten, digits above: 6 -> "six", 11 -> "11". */
export function numberWord(n: number): string {
  if (!Number.isInteger(n) || n < 0) throw new RangeError(`Not a count: ${n}`);
  return NUMBER_WORDS[n] ?? String(n);
}
const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);
const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? name;
/** Four-decimal grams with thousands separators: "1847.2000" -> "1,847.2000". */
export function groupGrams(grams: string): string {
  const [whole, rest] = grams.split('.');
  const sign = whole.startsWith('-') ? '-' : '';
  const digits = sign ? whole.slice(1) : whole;
  return `${sign}${digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${rest === undefined ? '' : `.${rest}`}`;
}
const gramsText = (units: number): string => groupGrams(unitsToGrams(units));
/** "09:12", the shop's wall clock at `at` (ms). */
export const shopClock = (at: number): string => formatShopTime(at).slice(11, 16);

/** The header (S2 AC2): "Six things are waiting on you", "One thing is waiting on you", "Nothing needs you". */
export function ownerHeadline(total: number): string {
  if (total <= 0) return 'Nothing needs you';
  if (total === 1) return 'One thing is waiting on you';
  return `${capitalise(numberWord(total))} things are waiting on you`;
}

/**
 * The mean of absolute gaps in units of 0.0001 g, in whole mg, half up (S3 AC2): 310 units is
 * 31 mg, 315 units is 32 mg. Integer (BigInt) arithmetic; null when there is no gap.
 */
export function averageGapMg(absUnits: readonly number[]): number | null {
  if (absUnits.length === 0) return null;
  const sum = absUnits.reduce((a, u) => a + BigInt(Math.abs(u)), 0n);
  const n = BigInt(absUnits.length);
  // units / 10 = mg; round(sum / (10 n)) half up = floor((2 sum + 10 n) / (20 n)).
  return Number((2n * sum + 10n * n) / (20n * n));
}

/** A card the queue returns, as the builders below fill it (S1 AC2, reading 2). */
export interface OwnerCardText {
  title: string;
  detail: string;
  note: string | null;
}

export interface MismatchCardInput {
  parcelCode: string;
  karigarName: string;
  /** Stored net gap, measured minus expected, in units. */
  gapUnits: number;
  /** Non-scrapped pieces held back. */
  pieces: number;
  measuredUnits: number;
  expectedUnits: number;
  stoppedAt: number;
  /** Absolute gaps of the karigar's last released parcels (at most six); empty when none. */
  recentGapsUnits: readonly number[];
}
/** "BATCH-2026-044 will not weigh up · 138 mg short" (S3 AC1). */
export function mismatchTitle(code: string, gapUnits: number): string {
  if (gapUnits === 0) return `${code} will not weigh up`;
  return `${code} will not weigh up · ${mgText(Math.abs(gapUnits))} ${gapUnits < 0 ? 'short' : 'over'}`;
}
/** "His last six parcels averaged 31 mg. Staff cannot release this one, only you can." (S3 AC2, AC3) */
export function mismatchNote(recentGapsUnits: readonly number[]): string | null {
  const average = averageGapMg(recentGapsUnits);
  if (average === null) return null;
  const n = recentGapsUnits.length;
  const last = n === 1 ? 'His last parcel' : `His last ${numberWord(n)} parcels`;
  return `${last} averaged ${average} mg. ${MISMATCH_STAFF_NOTE}`;
}
export function mismatchCard(i: MismatchCardInput): OwnerCardText {
  return {
    title: mismatchTitle(i.parcelCode, i.gapUnits),
    detail:
      `${i.karigarName} · ${i.pieces} ${plural(i.pieces, 'piece', 'pieces')} frozen · ` +
      `${gramsText(i.measuredUnits)} g vs ${gramsText(i.expectedUnits)} g expected · submitted ${shopClock(i.stoppedAt)}`,
    note: mismatchNote(i.recentGapsUnits),
  };
}

export interface ProblemCardTextInput extends ProblemCardInput {
  text: string;
  raisedAt: number;
  /** The job's agreed date (confirmed, else due) is today in Kolkata (reading 7). */
  dueToday: boolean;
}
/** The problem card: quoted text, then "Raised from the bench 08:40 · due today · a karigar can stop the line too" (S4 AC1). */
export function problemCard(i: ProblemCardTextInput): OwnerCardText {
  let note = problemRaisedLine(i.raisedByRole, shopClock(i.raisedAt));
  if (i.dueToday) note += ' · due today';
  if (i.raisedByRole === 'karigar') note += ' · a karigar can stop the line too';
  return { title: problemCardTitle(i), detail: `"${i.text}"`, note };
}

export interface EditCardItem {
  proposedBy: string;
  tagNo: string;
  field: EditableField;
  /** After minus before, in units, for a weight field; null for the others. */
  deltaUnits: number | null;
}
/** "Rajesh wants 40 mg off TAG-8841" for a gross weight decrease, else "Deepak wants the stone count changed on TAG-9012" (reading 5). */
export function editLine(e: EditCardItem): string {
  const who = firstName(e.proposedBy);
  if (e.field === 'grossG' && e.deltaUnits !== null && e.deltaUnits < 0) return `${who} wants ${mgText(-e.deltaUnits)} off ${e.tagNo}`;
  return `${who} wants the ${EDIT_FIELD_WORDS[e.field]} changed on ${e.tagNo}`;
}
/**
 * The edits card (S5 AC1, AC2): `total` open proposals, `named` the oldest of them (at most
 * EDITS_CARD_NAMED are used); more than that ends "and 2 more".
 */
export function editsCard(total: number, named: readonly EditCardItem[]): OwnerCardText {
  const shown = named.slice(0, EDITS_CARD_NAMED).map(editLine);
  const more = total - shown.length;
  const detail = more > 0 ? `${shown.join(' · ')} · and ${more} more` : shown.join(' · ');
  return {
    title: `${total} ${plural(total, 'edit', 'edits')} proposed on ${plural(total, 'a tag', 'tags')} in stock`,
    detail,
    note: EDITS_CARD_NOTE,
  };
}

export interface ScrapCardItem {
  pieceName: string;
  daysInStock: number;
  pureUnits: number;
  requestedBy: string | null;
}
/** "Temple Nakshi Haram · 108 days unsold · 78.4000 g pure gold · asked by Rajesh" (S5 AC3). */
export function scrapLine(s: ScrapCardItem): string {
  const parts = [s.pieceName, `${s.daysInStock} ${plural(s.daysInStock, 'day', 'days')} unsold`, `${gramsText(s.pureUnits)} g pure gold`];
  if (s.requestedBy) parts.push(`asked by ${firstName(s.requestedBy)}`);
  return parts.join(' · ');
}
/** The scrap card: `total` pending requests, `named` the oldest of them; `metalPool` false drops the pool from the note. */
export function scrapCard(total: number, named: readonly ScrapCardItem[], metalPool = true): OwnerCardText {
  const shown = named.slice(0, EDITS_CARD_NAMED).map(scrapLine);
  const more = total - shown.length;
  return {
    title: `${total} ${plural(total, 'piece', 'pieces')} to be marked as scrap`,
    detail: more > 0 ? `${shown.join(' | ')} | and ${more} more` : shown.join(' | '),
    note: metalPool ? SCRAP_CARD_NOTE : SCRAP_CARD_NOTE_NO_POOL,
  };
}

export const APPROVAL_RETURN_CARD_NOTE = 'Accept it to put the piece back in stock, or reject it to keep it out with the customer.';
export const APPROVAL_OVERDUE_CARD_NOTE = 'Open the memo to see which pieces are still out.';
export interface ApprovalReturnCardInput {
  code: string;
  /** Tag numbers of the held lines, oldest first. */
  tags: readonly string[];
  /** Whole days the oldest held line has waited for the owner. */
  daysHeld: number;
}
/** "APR-2026-001 · TAG-8841 came back at a different weight" (no customer name or phone). */
export function approvalReturnCard(i: ApprovalReturnCardInput): OwnerCardText {
  const shown = i.tags.slice(0, EDITS_CARD_NAMED);
  const more = i.tags.length - shown.length;
  const named = more > 0 ? `${shown.join(', ')} and ${more} more` : shown.join(', ');
  const waiting = i.daysHeld <= 0 ? 'waiting since today' : `waiting ${i.daysHeld} ${plural(i.daysHeld, 'day', 'days')}`;
  return {
    title: `${i.code} · ${i.tags.length} ${plural(i.tags.length, 'piece', 'pieces')} came back at a different weight`,
    detail: `${named} · ${waiting}`,
    note: APPROVAL_RETURN_CARD_NOTE,
  };
}
export interface ApprovalOverdueItem {
  code: string;
  /** Pieces still out or held. */
  pieceCount: number;
  /** Shop date YYYY-MM-DD. */
  dueDate: string;
  daysOver: number;
}
/** "APR-2026-001 · 2 pieces still out · due 12 Dec 2026 · 2 days over" (no customer name or phone). */
export function approvalOverdueLine(a: ApprovalOverdueItem): string {
  return `${a.code} · ${a.pieceCount} ${plural(a.pieceCount, 'piece', 'pieces')} still out · due ${journeyDateLabel(a.dueDate)} · ${a.daysOver} ${plural(a.daysOver, 'day', 'days')} over`;
}
/** The overdue card: `count` memos past their due date, `named` the most overdue first (at most EDITS_CARD_NAMED are used). */
export function approvalOverdueCard(count: number, named: readonly ApprovalOverdueItem[]): OwnerCardText {
  const shown = named.slice(0, EDITS_CARD_NAMED).map(approvalOverdueLine);
  const more = count - shown.length;
  return {
    title: count === 1 ? '1 memo on approval is past its due date' : `${count} memos on approval are past their due date`,
    detail: more > 0 ? `${shown.join(' | ')} | and ${more} more` : shown.join(' | '),
    note: APPROVAL_OVERDUE_CARD_NOTE,
  };
}
/** "Sharma wedding enquiry (11 h) · bulk chain order from Erode (9 h)" (S6 AC1). */
export function lateLeadsDetail(items: readonly { title: string; hoursWaiting: number }[]): string {
  return items.map((l) => `${l.title} (${l.hoursWaiting} h)`).join(' · ');
}
/** "2 karigar jobs past their agreed date" (S6 AC2). */
export function overdueJobsTitle(count: number): string {
  return count === 1 ? '1 karigar job past its agreed date' : `${count} karigar jobs past their agreed date`;
}
/** "Mahesh Soni 3 days over · Lakshmi Devi 1 day over · both reminded automatically" (S6 AC2). */
export function overdueJobsDetail(jobs: readonly { karigarName: string; overdueDays: number; reminded: boolean }[]): string {
  const lines = jobs.map((j) => `${j.karigarName} ${j.overdueDays} ${plural(j.overdueDays, 'day', 'days')} over`);
  const reminded = jobs.filter((j) => j.reminded).length;
  const total = jobs.length;
  if (reminded === 0) return lines.join(' · ');
  const tail =
    reminded < total
      ? `${reminded} of ${total} reminded automatically`
      : total === 1
        ? 'reminded automatically'
        : total === 2
          ? 'both reminded automatically'
          : 'all reminded automatically';
  return `${lines.join(' · ')} · ${tail}`;
}

/** "this morning" before 12:00 in Kolkata, else "today" (S7). */
export const wentThroughWhen = (at: number): string => (Number(shopClock(at).slice(0, 2)) < 12 ? 'this morning' : 'today');
/** "3 parcels went live this morning without you" (S7 AC2). */
export function wentThroughHeadline(parcelCount: number, at: number): string {
  const when = wentThroughWhen(at);
  if (parcelCount === 0) return `No parcel went live ${when} without you`;
  return `${parcelCount} ${plural(parcelCount, 'parcel', 'parcels')} went live ${when} without you`;
}
/** "35 pieces · 1,284.0000 g pure gold · all three matched, so the staff who tagged them released them" (S7 AC2). */
export function wentThroughSummary(parcelCount: number, pieceCount: number, pureGoldG: string): string {
  const matched =
    parcelCount === 1
      ? 'it matched, so the staff who tagged it released it'
      : `${parcelCount === 2 ? 'both' : `all ${numberWord(parcelCount)}`} matched, so the staff who tagged them released them`;
  return `${pieceCount} ${plural(pieceCount, 'piece', 'pieces')} · ${groupGrams(pureGoldG)} g pure gold · ${matched}`;
}
/** "11 pieces went out · 4 wishes sent" (S7 AC3). */
export function wentThroughOutLine(piecesOut: number, wishesSent: number): string {
  return `${piecesOut} ${plural(piecesOut, 'piece', 'pieces')} went out · ${wishesSent} ${plural(wishesSent, 'wish', 'wishes')} sent`;
}

/** "196.4000 g of gold has not moved in 90 days" (S11 AC1). */
export function ageingTitle(pureGoldG: string, thresholdDays: number): string {
  return `${groupGrams(pureGoldG)} g of gold has not moved in ${thresholdDays} ${plural(thresholdDays, 'day', 'days')}`;
}
/** "6 pieces, mostly Temple style · tied up on the floor · oldest is 108 days" (S11 AC1). */
export function ageingDetail(pieceCount: number, mostlyStyle: string | null, oldestDays: number): string {
  const count = `${pieceCount} ${plural(pieceCount, 'piece', 'pieces')}`;
  const what = mostlyStyle ? `${count}, mostly ${mostlyStyle} style` : count;
  return `${what} · tied up on the floor · oldest is ${oldestDays} ${plural(oldestDays, 'day', 'days')}`;
}
