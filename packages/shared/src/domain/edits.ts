import type { EditableField, EditStatus, PieceEdit } from '../types/jewellery.js';
import { MIN } from './clock.js';
import { checkHuidFormat, HUID_MESSAGES } from './tag-rules.js';
import { gramsToUnits, netUnits } from './weights.js';
export const TOKEN_TTL_MS = 10 * MIN;
/** The fields a tag edit may change (EP-25-S1). */
export const EDITABLE_FIELDS = ['grossG', 'stoneG', 'stoneCount', 'purity', 'huid', 'name'] as const satisfies readonly EditableField[];
export const EDIT_STATUSES = ['proposed', 'token_sent', 'applied', 'refused', 'void'] as const satisfies readonly EditStatus[];
/** How each field is named in sentences and notices: "gross weight", "HUID". */
export const EDIT_FIELD_WORDS: Record<EditableField, string> = {
  grossG: 'gross weight',
  stoneG: 'stone weight',
  stoneCount: 'stone count',
  purity: 'purity',
  huid: 'HUID',
  name: 'name',
};
/** The shortest reason a proposal accepts, after trimming. */
export const MIN_EDIT_REASON = 3;
/** Every sentence the edit flow shows (EP-25). */
export const EDIT_MESSAGES = {
  reasonNeeded: 'Say why. The owner will read this.',
  sameValue: (words: string) => `That is already the ${words}.`,
  notInStock: (tag: string) => `${tag} is not in stock, so it cannot be edited.`,
  alreadyOpen: (tag: string) => `An edit is already waiting for the owner on ${tag}.`,
  stonesOverGross: 'Stones cannot weigh more than the piece.',
  stoneCountWhole: 'Stone count must be a whole number.',
  weightFormat: 'Type the new weight in grams, up to four decimals.',
  typeValue: 'Type the new value.',
  alreadyDecided: 'This proposal has already been decided.',
  askForToken: 'Ask for a token first.',
  tokenExpired: 'That token has expired. Ask for a new one.',
  tokenWrong: 'That token is not right. Check the code on your WhatsApp.',
  tooManyWrong: 'Too many wrong tokens. Ask for a new one.',
  tooManyCodes: 'Too many codes sent. Wait a few minutes and try again.',
  sendFailed: 'The code could not be sent. Try again.',
  ownerOnly: 'Only the owner can approve a tag edit.',
} as const;
/** A parsed new value: weights in units of 0.0001 g, stone count as an integer, the rest as text. */
export type EditValue = { units: number } | { count: number } | { text: string };
export type EditValueParse = { ok: true; value: EditValue } | { ok: false; message: string };
const isWeight = (field: EditableField): field is 'grossG' | 'stoneG' => field === 'grossG' || field === 'stoneG';
/**
 * The typed new value for `field`, checked on its own: weights as grams with up to four decimals
 * (gross above zero, stones zero or more), stone count a whole number, HUID by the HUID rule and
 * upper-cased, name and purity code trimmed and not empty.
 */
export function parseEditValue(field: EditableField, raw: string): EditValueParse {
  const t = raw.trim();
  if (t === '') return { ok: false, message: EDIT_MESSAGES.typeValue };
  if (isWeight(field)) {
    const w = gramsToUnits(t);
    if (!w.ok || w.units < 0 || (field === 'grossG' && w.units === 0)) return { ok: false, message: EDIT_MESSAGES.weightFormat };
    return { ok: true, value: { units: w.units } };
  }
  if (field === 'stoneCount') {
    if (!/^\d+$/.test(t) || !Number.isSafeInteger(Number(t))) return { ok: false, message: EDIT_MESSAGES.stoneCountWhole };
    return { ok: true, value: { count: Number(t) } };
  }
  if (field === 'huid') {
    const h = checkHuidFormat(t);
    if (!h.ok) return { ok: false, message: h.message };
    if (h.huid === null) return { ok: false, message: HUID_MESSAGES.format };
    return { ok: true, value: { text: h.huid } };
  }
  return { ok: true, value: { text: t } };
}
const sameValue = (a: EditValue, b: EditValue): boolean => {
  if ('units' in a && 'units' in b) return a.units === b.units;
  if ('count' in a && 'count' in b) return a.count === b.count;
  if ('text' in a && 'text' in b) return a.text === b.text;
  return false;
};
/** The piece facts a new value is checked against; `current` is the field's value today. */
export interface EditPieceFacts {
  grossUnits: number;
  stoneUnits: number;
  current: EditValue;
}
/** A message when the new value is the current one or makes the stones outweigh the piece, else null. */
export function checkEditAgainstPiece(field: EditableField, value: EditValue, piece: EditPieceFacts): string | null {
  if (sameValue(value, piece.current)) return EDIT_MESSAGES.sameValue(EDIT_FIELD_WORDS[field]);
  if ('units' in value) {
    const gross = field === 'grossG' ? value.units : piece.grossUnits;
    const stone = field === 'stoneG' ? value.units : piece.stoneUnits;
    if (stone > gross) return EDIT_MESSAGES.stonesOverGross;
  }
  return null;
}
/** The signed change of a weight edit in units: after minus before. */
export const editDeltaUnits = (beforeUnits: number, afterUnits: number): number => afterUnits - beforeUnits;
/** The piece's net weight in units once a weight edit is applied. */
export function netAfterUnits(field: 'grossG' | 'stoneG', afterUnits: number, piece: { grossUnits: number; stoneUnits: number }): number {
  return field === 'grossG' ? netUnits(afterUnits, piece.stoneUnits) : netUnits(piece.grossUnits, afterUnits);
}
/** Six digits, derived from the store's counter so transitions stay pure (web prototype only). */
export function makeToken(seq: number): string {
  return String(((seq * 7919 + 480913) % 900000) + 100000);
}
/** "480913" -> "480 913". */
export const formatToken = (t: string): string => `${t.slice(0, 3)} ${t.slice(3)}`;
const clean = (t: string): string => t.replace(/\s+/g, '');
export type TokenCheck = 'ok' | 'wrong' | 'expired' | 'none';
export function checkToken(edit: PieceEdit, entered: string, now: number): TokenCheck {
  if (!edit.token || edit.tokenIssuedAt === null) return 'none';
  if (now - edit.tokenIssuedAt > TOKEN_TTL_MS) return 'expired';
  return clean(entered) === edit.token ? 'ok' : 'wrong';
}
export const tokenValid = (edit: PieceEdit, entered: string, now: number): boolean => checkToken(edit, entered, now) === 'ok';
