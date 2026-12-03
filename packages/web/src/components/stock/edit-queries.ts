import { EDIT_FIELD_WORDS, fmtAuditTime, formatShopTime, gramsToUnits, netUnits, unitsToGrams } from '@goldsmith/shared';
import type { EditableField, EditProposalItem, OperationResult } from '@goldsmith/shared';
import { defineAction } from '../../query/action-controller';
import { defineQuery } from '../../query/query-client';
import type { QueryRef } from '../../query/query-keys';
import { askFieldWords, changeText, historyFieldWords, isWeightField } from './edit-words';
import type { PieceFacts } from './stock-queries';
/**
 * The reads and actions of the edit flow (EP-25): `edit-propose`, `edit-apply` and the piece
 * drawer. The server sends every value as a display string (grams to four decimals); the lines
 * here only join them. A gram change shown in milligrams is worked out on integer units of
 * 0.0001 g (1 unit = 0.1 mg), never on floats.
 */
export type EditItem = EditProposalItem;
export type EditHistoryPage = OperationResult<'listPieceEditHistory'>;
export type OpenEdit = NonNullable<EditHistoryPage['open']>;
export const EDIT_PAGE_SIZE = 50;
/** The owner's queue (`listEditProposals`), oldest first. */
export const EDIT_QUEUE_INPUT = { pageSize: EDIT_PAGE_SIZE } as const;
/** One proposal; an answer with an older version of the edit than the one held is dropped. */
export const editProposalQuery = (editId: string) =>
  defineQuery({ op: 'readEditProposal', input: { editId }, versionsOf: (d) => ({ [d.edit.editId]: d.edit.version }) });
/** A piece's decided edits, newest first, and its open one. */
export const pieceEditHistoryQuery = (tagNo: string) => defineQuery({ op: 'listPieceEditHistory', input: { tagNo, pageSize: EDIT_PAGE_SIZE } });
/** The cached reads every edit action changes. */
const editAffects = (tagNo?: string): QueryRef[] => [
  { op: 'listEditProposals' },
  { op: 'readEditProposal' },
  tagNo ? { op: 'listPieceEditHistory', input: { tagNo, pageSize: EDIT_PAGE_SIZE } } : { op: 'listPieceEditHistory' },
  tagNo ? { op: 'readPiece', input: { tagNo } } : { op: 'readPiece' },
  { op: 'listPieces' },
  { op: 'readStockTotals' },
];
export const proposeEditAction = defineAction({ op: 'proposeEdit', affects: (input) => editAffects(input.tagNo), fallback: 'The proposal could not be sent.' });
export const ownerAgreeEditAction = defineAction({ op: 'ownerAgreeEdit', affects: () => editAffects(), fallback: 'A token could not be sent.' });
export const applyEditAction = defineAction({ op: 'applyEdit', affects: () => editAffects(), fallback: 'The change could not be applied.' });
export const refuseEditAction = defineAction({ op: 'refuseEdit', affects: () => editAffects(), fallback: 'The proposal could not be refused.' });
/** A first name: "Rajesh Verma" -> "Rajesh". */
export const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? name;
/** Milligrams of a units figure, no sign: 400 -> "40 mg", 5 -> "0.5 mg". */
export function mgText(units: number): string {
  const abs = Math.abs(units);
  const rest = abs % 10;
  return `${Math.trunc(abs / 10).toLocaleString('en-US')}${rest ? `.${rest}` : ''} mg`;
}
/** The units of a signed gram string ("-0.0400" -> -400); null when it is not one. */
const unitsOf = (g: string | null): number | null => {
  if (g === null) return null;
  const w = gramsToUnits(g);
  return w.ok ? w.units : null;
};
/** "(−40 mg)", "(+40 mg)"; empty for no weight change. */
export function deltaText(deltaG: string | null): string {
  const u = unitsOf(deltaG);
  if (u === null || u === 0) return '';
  return `(${u < 0 ? '−' : '+'}${mgText(u)})`;
}
/** "RAJESH ASKS · TAG-8841 weight · 48.6500 → 48.6100 g (−40 mg)" (EP-25-S4 AC1). */
export function askLine(e: Pick<EditItem, 'proposedBy' | 'tagNo' | 'field' | 'from' | 'to' | 'deltaG'>): string {
  const delta = deltaText(e.deltaG);
  return `${firstName(e.proposedBy.name).toUpperCase()} ASKS · ${e.tagNo} ${askFieldWords[e.field]} · ${changeText(e.field, e.from, e.to)}${delta ? ` ${delta}` : ''}`;
}
/** "pure gold would go 41.5900 → 41.5500 g"; null unless a weight field. */
export const netLine = (e: Pick<EditItem, 'netBeforeG' | 'netAfterG'>): string | null =>
  e.netBeforeG !== null && e.netAfterG !== null ? `pure gold would go ${e.netBeforeG} → ${e.netAfterG} g` : null;
/** What the proposer wants, in the card and the notice. */
function wants(e: Pick<EditItem, 'field' | 'tagNo' | 'deltaG'>, card: boolean): string {
  const u = unitsOf(e.deltaG);
  if (e.field === 'grossG' && u !== null && u !== 0) {
    if (u < 0) return card ? `wants to shave ${mgText(u)} off ${e.tagNo}` : `wants ${mgText(u)} off ${e.tagNo}`;
    return card ? `wants to add ${mgText(u)} to ${e.tagNo}` : `wants ${mgText(u)} added to ${e.tagNo}`;
  }
  return `wants the ${EDIT_FIELD_WORDS[e.field]} changed on ${e.tagNo}`;
}
/** "11:04" in shop time (Asia/Kolkata). */
export const shopClock = (at: string): string => formatShopTime(Date.parse(at)).slice(11, 16);
/** "just now", "1 minute ago", "2 minutes ago", "3 hours ago", "2 days ago". */
export function agoText(at: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(at)) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'} ago`;
}
/** "Rajesh wants to shave 40 mg off TAG-8841 · Antique Kundan Choker · asked 11:04, 2 minutes ago" (EP-25-S4 AC2). */
export function cardLine(e: Pick<EditItem, 'proposedBy' | 'field' | 'tagNo' | 'deltaG' | 'pieceName' | 'proposedAt'>, now: number): string {
  const asked = e.proposedAt ? ` · asked ${shopClock(e.proposedAt)}, ${agoText(e.proposedAt, now)}` : '';
  return `${firstName(e.proposedBy.name)} ${wants(e, true)} · ${e.pieceName}${asked}`;
}
/** "2 edits proposed on tags in stock · Rajesh wants 40 mg off TAG-8841 · Deepak wants …" (EP-25-S4 AC3). */
export function queueNotice(items: readonly Pick<EditItem, 'proposedBy' | 'field' | 'tagNo' | 'deltaG'>[]): string | null {
  if (items.length === 0) return null;
  const head = `${items.length} ${items.length === 1 ? 'edit' : 'edits'} proposed on tags in stock`;
  return [head, ...items.map((e) => `${firstName(e.proposedBy.name)} ${wants(e, false)}`)].join(' · ');
}
/** "Gross 48.6500 → 48.6100 g · Rajesh Verma · Applied by Sanjay Seth" (EP-25-S13 AC1). */
export function historyLine(e: Pick<EditItem, 'field' | 'from' | 'to' | 'proposedBy' | 'status' | 'decidedBy' | 'voidReason'>): string {
  return `${historyFieldWords[e.field]} ${changeText(e.field, e.from, e.to)} · ${e.proposedBy.name} · ${decisionWords(e)}`;
}
/** "Applied by Sanjay Seth", "The owner refused this edit", "Void · piece sold", "Waiting for the owner". */
export function decisionWords(e: Pick<EditItem, 'status' | 'decidedBy' | 'voidReason'>): string {
  if (e.status === 'applied') return e.decidedBy ? `Applied by ${e.decidedBy.name}` : 'Applied';
  if (e.status === 'refused') return 'The owner refused this edit';
  if (e.status === 'void') return e.voidReason ? `Void · piece ${e.voidReason}` : 'Void';
  return 'Waiting for the owner';
}
/** When a decided edit was decided, in shop time; null when not recorded. */
export const decidedWhen = (e: Pick<EditItem, 'decidedAt'>): string | null => (e.decidedAt ? fmtAuditTime(e.decidedAt) : null);
/** "Rajesh Verma has asked to change the gross weight on TAG-8841." */
export const openLine = (open: OpenEdit, tagNo: string): string => `${open.proposedBy.name} has asked to change the ${EDIT_FIELD_WORDS[open.field]} on ${tagNo}.`;
/** The current value of a field on the piece, as `edit-propose` shows it under From. */
export function currentValue(piece: PieceFacts, field: EditableField): string {
  if (field === 'grossG') return piece.grossG;
  if (field === 'stoneG') return piece.stoneG;
  if (field === 'stoneCount') return piece.stoneCount === null ? '' : String(piece.stoneCount);
  if (field === 'purity') return piece.purity ?? '';
  if (field === 'huid') return piece.huid ?? '';
  return piece.name;
}
/**
 * What a typed weight does, before it is sent: "taking off 40 mg" and "Pure gold would go 41.5900 →
 * 41.5500 g." (EP-25-S2 AC1). Null when the field is not a weight, the text is not a weight yet, or
 * nothing changes. Integer units only.
 */
export function proposeChange(piece: Pick<PieceFacts, 'grossG' | 'stoneG'>, field: EditableField, typed: string): { change: string; net: string } | null {
  if (!isWeightField(field)) return null;
  const to = gramsToUnits(typed);
  const gross = gramsToUnits(piece.grossG);
  const stone = gramsToUnits(piece.stoneG);
  if (!to.ok || !gross.ok || !stone.ok || to.units < 0) return null;
  const from = field === 'grossG' ? gross.units : stone.units;
  const delta = to.units - from;
  if (delta === 0) return null;
  const before = netUnits(gross.units, stone.units);
  const after = field === 'grossG' ? netUnits(to.units, stone.units) : netUnits(gross.units, to.units);
  return {
    change: `${delta < 0 ? 'taking off' : 'adding'} ${mgText(delta)}`,
    net: `Pure gold would go ${unitsToGrams(before)} → ${unitsToGrams(after)} g.`,
  };
}
