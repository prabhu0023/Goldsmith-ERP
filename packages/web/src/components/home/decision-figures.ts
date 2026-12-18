import { addShopDays, gramsToUnits, shopDate, shopDateTime, unitsToGrams } from '@goldsmith/shared';
/** The id of the queue section on the Decisions page; the Needs you tile jumps to it. */
export const QUEUE_SECTION_ID = 'decision-queue';
/** Pure figures behind the pictures on the Decisions page. Nothing here draws; nothing divides by zero. */
const pct = (part: number, whole: number): number => (whole > 0 ? (part / whole) * 100 : 0);
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const count = (n: number): number => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
export function queueSplit({ blockingCount, lateCount }: { blockingCount: number; lateCount: number }) {
  const blocking = count(blockingCount);
  const late = count(lateCount);
  const state: 'clear' | 'late' | 'stopped' = blocking > 0 ? 'stopped' : late > 0 ? 'late' : 'clear';
  return { blocking, late, total: blocking + late, state };
}
export type GoldPlace = 'floor' | 'karigars' | 'pool';
/** The share of gold by place. `poolG` is null when the metal pool is off. Bad gram text counts as 0. */
export function goldShares({ floorG, karigarsG, poolG }: { floorG: string; karigarsG: string; poolG: string | null }) {
  const units = (g: string): number => {
    const r = gramsToUnits(g);
    return r.ok && r.units > 0 ? r.units : 0;
  };
  const parts: { key: GoldPlace; units: number }[] = [
    { key: 'floor', units: units(floorG) },
    { key: 'karigars', units: units(karigarsG) },
  ];
  if (poolG !== null) parts.push({ key: 'pool', units: units(poolG) });
  const total = parts.reduce((sum, p) => sum + p.units, 0);
  return parts.map((p) => ({ ...p, pct: pct(p.units, total) }));
}
/** Metal loss against the allowance tick, both in basis points. */
export function lossBar({ metalLossBp, wastageBp }: { metalLossBp: number; wastageBp: number }) {
  const loss = count(metalLossBp);
  const allowance = count(wastageBp);
  const scale = Math.max(Math.max(loss, allowance) * 1.25, 1);
  return { fillPct: clamp(pct(loss, scale), 0, 100), markPct: clamp(pct(allowance, scale), 0, 100) };
}
/** The first letters of at most two words: "Mahesh Soni" -> "MS". */
export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => Array.from(w)[0]?.toUpperCase() ?? '')
    .join('');
}

/** Basis points as a percent with two decimals: 250 -> "2.50". */
export const percent = (bp: number): string => `${Math.trunc(bp / 100)}.${String(bp % 100).padStart(2, '0')}`;

const units = (g: string): number => {
  const r = gramsToUnits(g);
  return r.ok && r.units > 0 ? r.units : 0;
};
/** The shop's calendar week (Monday to Sunday by default, Asia/Kolkata) that holds `nowMs`. `startMs` is Monday 00:00 shop time. */
export function shopWeek(nowMs: number, weekStartsOn = 1) {
  const today = shopDate(nowMs);
  const [y, m, d] = today.split('-').map(Number);
  const back = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() - weekStartsOn + 7) % 7;
  const start = addShopDays(today, -back);
  const days = Array.from({ length: 7 }, (_, i) => addShopDays(start, i));
  return { today, start, end: days[6], startMs: shopDateTime(start, 0, 0), days };
}
export type ShopWeek = ReturnType<typeof shopWeek>;
/** "W" and "7" for 2026-10-07. */
export function dayLabel(date: string): { weekday: string; dayNum: string } {
  const [y, m, d] = date.split('-').map(Number);
  return { weekday: 'SMTWTFS'[new Date(Date.UTC(y, m - 1, d)).getUTCDay()], dayNum: String(d) };
}
export type StockPart = 'showroom' | 'aged' | 'karigars';
/**
 * Pure gold on hand: the showroom (floor minus the aged part), the aged part and what is with karigars, in integer units.
 * Aged is clamped to the floor. Bad gram text counts as 0.
 */
export function stockSplit({ floorG, agedG, karigarsG }: { floorG: string; agedG: string; karigarsG: string }) {
  const floor = units(floorG);
  const aged = Math.min(units(agedG), floor);
  const raw = [
    { key: 'showroom' as const, units: floor - aged },
    { key: 'aged' as const, units: aged },
    { key: 'karigars' as const, units: units(karigarsG) },
  ];
  const total = raw.reduce((sum, p) => sum + p.units, 0);
  return { totalG: unitsToGrams(total), parts: raw.map((p) => ({ ...p, g: unitsToGrams(p.units), pct: pct(p.units, total) })) };
}
interface JobCard {
  id: string;
  agreedDate: string | null;
  overdueDays: number;
}
/**
 * The jobs strip: open jobs by agreed date across the week, and the late ones dated before it.
 * A late job sits in its lane and in `overdue`; it is counted once. `overdue` is the server's own list length.
 */
export function jobStrip(lanes: { lanes: Record<string, JobCard[]>; overdue: JobCard[] }, week: ShopWeek) {
  const byId = new Map<string, JobCard>();
  for (const card of [...Object.values(lanes.lanes).flat(), ...lanes.overdue]) byId.set(card.id, card);
  const cards = [...byId.values()];
  const days = week.days.map((date) => {
    const here = cards.filter((c) => c.agreedDate === date);
    return { date, count: here.length, overdue: here.filter((c) => c.overdueDays > 0).length, today: date === week.today };
  });
  const earlier = { count: cards.filter((c) => c.agreedDate !== null && c.agreedDate < week.start && c.overdueDays > 0).length };
  return { earlier, days, dueThisWeek: days.reduce((sum, d) => sum + d.count, 0), overdue: lanes.overdue.length };
}
/** Pieces sold since the week began, from one newest-first page. `capped` when the page ends inside the week. */
export function salesThisWeek(items: { at: string; pieceCount: number }[], nextCursor: string | null, week: ShopWeek) {
  const inWeek = items.filter((i) => Date.parse(i.at) >= week.startMs);
  const oldest = items[items.length - 1];
  return {
    pieces: inWeek.reduce((sum, i) => sum + count(i.pieceCount), 0),
    capped: nextCursor !== null && oldest !== undefined && Date.parse(oldest.at) >= week.startMs,
  };
}
/** Leads waiting for a reply: those not yet opened (the tab count) plus the opened ones in the worked page. */
export function openLeads({ glance, rows, nextCursor }: { glance: number; rows: { state: string }[]; nextCursor: string | null }) {
  return { waiting: count(glance) + rows.filter((r) => r.state === 'opened').length, capped: nextCursor !== null };
}
const WON_KINDS = new Set(['lead_sold_from_stock', 'line_routed_make']);
/**
 * Leads decided in the entries read (newest first): won = a line sold from stock or sent to a karigar, lost = marked lost.
 * A lead counts once, by its newest outcome entry. With a next page the share is unknown.
 */
export function leadOutcomes(entries: { kind: string; entityId: string | null }[], nextCursor: string | null) {
  const outcome = new Map<string, 'won' | 'lost'>();
  for (const e of entries) {
    if (e.entityId === null || outcome.has(e.entityId)) continue;
    if (e.kind === 'lead_lost') outcome.set(e.entityId, 'lost');
    else if (WON_KINDS.has(e.kind)) outcome.set(e.entityId, 'won');
  }
  const won = [...outcome.values()].filter((o) => o === 'won').length;
  const lost = outcome.size - won;
  const decided = won + lost;
  const capped = nextCursor !== null;
  return { won, lost, decided, winPct: capped || decided === 0 ? null : Math.round((won / decided) * 100), capped };
}
