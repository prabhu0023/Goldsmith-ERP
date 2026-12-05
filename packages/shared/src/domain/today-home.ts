/**
 * Staff Today home (EP-31): the kinds, tones and order of the "needs you now" cards, and the words
 * of each card. The server builds the cards from the pipeline tables with these builders and ranks
 * them with `rankTodayCards`; the browser shows the list as it comes. Times are as of the read.
 * Nothing here reads the machine's time zone: the greeting and the date use Asia/Kolkata.
 */
import { DAY, HOUR, MIN } from './clock.js';
import { mgText } from './match-gate.js';
import { type ParcelStage, parcelStage } from './parcel-intake.js';
import { formatShopTime, shopDate } from './shop-time.js';
export const TODAY_CARD_KINDS = [
  'parcel_mismatch',
  'parcel_problem',
  'job_problem',
  'piece_problem',
  'parcel_unweighed',
  'parcel_untagged',
  'parcel_ready',
  'lead_sla',
  'more_leads',
] as const;
export type TodayCardKind = (typeof TODAY_CARD_KINDS)[number];
export const TODAY_CARD_TONES = ['stop', 'wait', 'gold'] as const;
export type TodayCardTone = (typeof TODAY_CARD_TONES)[number];
/** The route ids a Today card may open. Never an owner-only route (BR-31-3). */
export const TODAY_ACTION_ROUTES = ['parcel-match', 'parcel-arrival', 'parcel-tag', 'lead-review', 'lead-convert', 'leads', 'stock'] as const;
export type TodayActionRoute = (typeof TODAY_ACTION_ROUTES)[number];
/** Hours before the SLA from which a running lead gets a card (A3, decided as 2 until the owner says otherwise). */
export const LEAD_CARD_WINDOW_HOURS = 2;
/** Lead cards shown before the rest fold into one "more leads" card. */
export const LEAD_CARD_CAP = 3;
/** Where "Work it" goes: the convert screen of the lead (EP-30), where its lines are linked to stock or sent to make. */
export const LEAD_WORK_ROUTE: TodayActionRoute = 'lead-convert';
/**
 * The order of the cards (EP-31-S2, decided: leads first). Kinds in one tier rank together, by
 * `since` and then key. Stops and parcel cards follow in the order they were written in the story.
 */
export const TODAY_CARD_TIERS: readonly (readonly TodayCardKind[])[] = [
  ['lead_sla'],
  ['more_leads'],
  ['parcel_mismatch', 'parcel_problem'],
  ['job_problem', 'piece_problem'],
  ['parcel_unweighed', 'parcel_untagged', 'parcel_ready'],
];
const tierOf = (kind: TodayCardKind): number => TODAY_CARD_TIERS.findIndex((tier) => tier.includes(kind));
export interface TodayAction {
  label: string;
  route: TodayActionRoute;
  params: Record<string, string>;
}
export interface TodayCardBody {
  kind: TodayCardKind;
  tone: TodayCardTone;
  title: string;
  detail: string;
  /** Null when the card has none (a job: the story names no action). */
  action: TodayAction | null;
}
export interface RankableCard {
  key: string;
  kind: TodayCardKind;
  /** UTC ms the item started waiting (stopped, arrived); older ranks first. */
  since: number;
}
/** Tier, then oldest first, then key, so the order never depends on row order. */
export function rankTodayCards<T extends RankableCard>(cards: readonly T[]): T[] {
  return [...cards].sort((a, b) => {
    const byTier = tierOf(a.kind) - tierOf(b.kind);
    if (byTier !== 0) return byTier;
    if (a.since !== b.since) return a.since - b.since;
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });
}
/** "20 minutes ago", "7 hours ago", "1 day ago". */
export function agoWords(at: number, now: number): string {
  const diff = Math.max(0, now - at);
  if (diff < HOUR) return `${plural(Math.max(1, Math.floor(diff / MIN)), 'minute')} ago`;
  if (diff < DAY) return `${plural(Math.floor(diff / HOUR), 'hour')} ago`;
  return `${plural(Math.floor(diff / DAY), 'day')} ago`;
}
/** "1 piece", "12 pieces". */
export const plural = (n: number, one: string, many: string = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
/** The intake step a parcel is at: weigh, tag, then match. */
export function parcelStepRoute(stage: ParcelStage): 'parcel-arrival' | 'parcel-tag' | 'parcel-match' {
  return stage === 1 ? 'parcel-arrival' : stage === 2 ? 'parcel-tag' : 'parcel-match';
}
const parcelParams = (code: string): Record<string, string> => ({ parcelId: code });
export interface StoppedParcelInput {
  code: string;
  karigarName: string;
  /** Net gap in units of 0.0001 g; negative = the tags are short. */
  gapNetUnits: number;
  /** Pieces held back (not scrapped). */
  pieceCount: number;
  /** UTC ms the parcel stopped, if recorded. */
  stoppedAt: number | null;
}
/** A parcel stopped by a mismatch (S4 AC1). */
export function parcelMismatchCard(p: StoppedParcelInput, now: number): TodayCardBody {
  const sent = p.stoppedAt === null ? '' : ` Sent to him ${agoWords(p.stoppedAt, now)}.`;
  return {
    kind: 'parcel_mismatch',
    tone: 'stop',
    title: `Parcel from ${p.karigarName} is ${mgText(Math.abs(p.gapNetUnits))} ${p.gapNetUnits < 0 ? 'short' : 'over'}`,
    detail: `${p.code} · ${plural(p.pieceCount, 'piece')} held back from the showcase. Only the owner can release this.${sent}`,
    action: { label: 'Open parcel', route: 'parcel-match', params: parcelParams(p.code) },
  };
}
/** A parcel stopped by a raised problem (S4 AC2). */
export function parcelProblemCard(p: Pick<StoppedParcelInput, 'code' | 'karigarName'>): TodayCardBody {
  return {
    kind: 'parcel_problem',
    tone: 'stop',
    title: `Parcel ${p.code} from ${p.karigarName} is stopped`,
    detail: 'Someone raised a problem on it. Only the owner can start it again.',
    action: { label: 'Open parcel', route: 'parcel-match', params: parcelParams(p.code) },
  };
}
export interface RaisedProblemInput {
  /** The code of the job or the tag number of the piece. */
  targetId: string;
  text: string;
  raisedByName: string | null;
}
const raiser = (name: string | null): string => name ?? 'Someone';
/** A job with an open problem (S4 AC3). The story names no action. */
export function jobProblemCard(p: RaisedProblemInput): TodayCardBody {
  return {
    kind: 'job_problem',
    tone: 'stop',
    title: `${raiser(p.raisedByName)} stopped job ${p.targetId}`,
    detail: `${p.text} Only the owner can start it again.`,
    action: null,
  };
}
/** A piece with an open problem (S4 AC4). */
export function pieceProblemCard(p: RaisedProblemInput): TodayCardBody {
  return {
    kind: 'piece_problem',
    tone: 'stop',
    title: `${raiser(p.raisedByName)} stopped piece ${p.targetId}`,
    detail: `${p.text} Only the owner can start it again.`,
    action: { label: 'Open piece', route: 'stock', params: { pieceId: p.targetId } },
  };
}
export interface OpenParcelInput {
  code: string;
  karigarName: string;
  weighings: number;
  tagged: number;
  expected: number;
  /** UTC ms the parcel arrived. */
  arrivedAt: number;
}
/** An open parcel: not weighed, pieces still untagged, or fully tagged and ready to match (S5). */
export function openParcelCard(p: OpenParcelInput, now: number): TodayCardBody {
  const stage = parcelStage(p);
  const params = parcelParams(p.code);
  const route = parcelStepRoute(stage);
  if (stage === 1) {
    return {
      kind: 'parcel_unweighed',
      tone: 'gold',
      title: `${p.code} from ${p.karigarName} has not been weighed`,
      detail: 'Weigh the whole parcel before anything is tagged.',
      action: { label: 'Weigh it', route, params },
    };
  }
  if (stage === 2) {
    return {
      kind: 'parcel_untagged',
      tone: 'wait',
      title: `${plural(p.expected - p.tagged, 'piece')} still untagged in ${p.code}`,
      detail: `${p.karigarName}'s parcel · arrived ${agoWords(p.arrivedAt, now)}. Tag them to finish reconciling the parcel weight.`,
      action: { label: 'Tag pieces', route, params },
    };
  }
  return {
    kind: 'parcel_ready',
    tone: 'gold',
    title: `${p.code} is fully tagged and ready to match`,
    detail: `${p.karigarName}'s parcel · ${plural(p.expected, 'piece')}. Check it and release it to the showcase.`,
    action: { label: 'Match and release', route, params },
  };
}
export interface LeadCardInput {
  /** The lead's code (LD-2026-201); the card key and the `leadId` route parameter. */
  code: string;
  customerName: string;
  title: string;
  state: 'needs_glance' | 'opened' | 'being_worked' | 'converted' | 'lost';
  arrivedAt: number;
  late: boolean;
  slaHours: number;
}
/** A lead near or past its SLA (S6 AC1 to AC3). */
export function leadSlaCard(l: LeadCardInput, now: number): TodayCardBody {
  const limit = `${l.slaHours} h limit`;
  const review = l.state === 'needs_glance';
  return {
    kind: 'lead_sla',
    tone: l.late ? 'stop' : 'wait',
    title: l.late ? `${l.customerName}'s lead is past the ${limit}` : `${l.customerName}'s lead is close to the ${limit}`,
    detail: `${l.title} · arrived ${agoWords(l.arrivedAt, now)}. ${l.late ? 'The owner has been told.' : 'Open it before the owner is told.'}`,
    action: review
      ? { label: 'Check it', route: 'lead-review', params: { leadId: l.code } }
      : { label: 'Work it', route: LEAD_WORK_ROUTE, params: { leadId: l.code } },
  };
}
/** The one card for the leads past the cap (S6 AC4). */
export function moreLeadsCard(rest: number): TodayCardBody {
  return {
    kind: 'more_leads',
    tone: 'wait',
    title: `${rest} more ${rest === 1 ? 'lead is' : 'leads are'} close to or past the limit`,
    detail: 'They are all in the inbox.',
    action: { label: 'See leads', route: 'leads', params: {} },
  };
}
/** "Good morning" before 12:00, "Good afternoon" before 17:00, else "Good evening", by the shop's clock. */
export function shopGreeting(at: number): string {
  const hour = Number(formatShopTime(at).slice(11, 13));
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** "Sunday, 1 November 2026" for the shop's calendar day at `at`. */
export function shopLongDate(at: number): string {
  const [year, month, day] = shopDate(at).split('-').map(Number);
  return `${WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]}, ${day} ${MONTHS[month - 1]} ${year}`;
}
/**
 * The line under a wish row on Today (S9 AC1, AC2): "VIP Bridal · last bought Polki kada" for one
 * named purchase, "High net worth · 4 purchases" for the rest, the group alone with none.
 */
export function wishDueLine(input: { group: string; lastPieceName: string | null; pieceCount: number }): string {
  if (input.pieceCount === 1 && input.lastPieceName) return `${input.group} · last bought ${input.lastPieceName}`;
  if (input.pieceCount >= 1) return `${input.group} · ${plural(input.pieceCount, 'purchase')}`;
  return input.group;
}
