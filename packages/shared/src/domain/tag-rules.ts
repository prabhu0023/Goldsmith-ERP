/**
 * Tag number and HUID rules (EP-15-S6, S7, S8), shared so the client can check as the user types
 * and the server repeats the same check on save.
 *
 * Tag numbers: the decided format is TAG-MMYY-NNNN. MM and YY are the shop month and year
 * (Asia/Kolkata) when the number is handed out; NNNN is one shop counter that never resets, so
 * TAG-1126-9405 is followed by TAG-1226-9406. It is zero-padded to four digits and grows past
 * 9999 (TAG-1126-10000). Older TAG-NNNN numbers are kept as they are and count towards the
 * counter's start.
 */
import { shopDate } from './shop-time.js';
export const TAG_FORMAT = 'TAG-MMYY-NNNN';
/** A tag number in either form: TAG-9404 or TAG-1126-9405. Group 2 is the counter number. */
const TAG_NUMBER = /^TAG-([0-9]{4}-)?([0-9]{1,9})$/;
/** The tag number for counter value `n`, handed out at `atMs`. */
export function formatTagNumber(n: number, atMs: number): string {
  const [year, month] = shopDate(atMs).split('-');
  return `TAG-${month}${year.slice(-2)}-${String(n).padStart(4, '0')}`;
}
/** Trimmed and upper-cased: " tag-8841 " is TAG-8841. */
export const normaliseTagNumber = (raw: string): string => raw.trim().toUpperCase();
/** A tag in the current format: group 1 is MMYY, group 2 the counter (four digits or more). */
const TAG_MMYY_NUMBER = /^TAG-([0-9]{4})-([0-9]{4,9})$/;
/** The digits-only form as printed in the barcode: MMYY then the counter, 8 digits or more. */
const TAG_DIGITS = /^([0-9]{4})([0-9]{4,9})$/;
/**
 * The digits-only form of a TAG-MMYY-NNNN tag (TAG-0526-0001 is 05260001), as the printed barcode
 * encodes it. Null for any other tag (older TAG-9404, hand-typed): those have no digits-only form.
 */
export function tagDigitsOnly(tag: string): string | null {
  const m = TAG_MMYY_NUMBER.exec(normaliseTagNumber(tag));
  return m ? `${m[1]}${m[2]}` : null;
}
/**
 * A typed or scanned value as the stored tag number. The barcode scans as digits only
 * (05260001), so 8 to 13 digits become TAG-MMYY-NNNN; anything else is just trimmed and upper-cased.
 */
export function scannedTagNumber(raw: string): string {
  const tag = normaliseTagNumber(raw);
  const m = TAG_DIGITS.exec(tag);
  return m ? `TAG-${m[1]}-${m[2]}` : tag;
}
/** The counter number of a tag (9404 for TAG-9404, 9405 for TAG-1126-9405), or null. */
export function tagNumberNumber(tag: string): number | null {
  const m = TAG_NUMBER.exec(normaliseTagNumber(tag));
  return m ? Number(m[2]) : null;
}
export const TAG_MESSAGES = {
  empty: 'Give the piece a tag number.',
} as const;
/** "TAG-8841 is already used on another piece." */
export const tagUsedMessage = (tag: string): string => `${tag} is already used on another piece.`;
/** The HUID rule: 6 characters, letters A to Z and digits 0 to 9 (EP-15-S8). */
export const HUID_RULE = { length: 6, pattern: /^[A-Z0-9]{6}$/ } as const;
export const HUID_MESSAGES = {
  format: 'A HUID is 6 letters and digits, like 9X82K1.',
} as const;
export type HuidCheck = { ok: true; huid: string | null } | { ok: false; message: string };
/** Trim and upper-case, then check the rule. An empty HUID passes as null (a HUID is not required). */
export function checkHuidFormat(raw: string | null | undefined): HuidCheck {
  const huid = (raw ?? '').trim().toUpperCase();
  if (huid === '') return { ok: true, huid: null };
  if (!HUID_RULE.pattern.test(huid)) return { ok: false, message: HUID_MESSAGES.format };
  return { ok: true, huid };
}
/** "9X82K1 is already on TAG-2026-8841." */
export const huidUsedMessage = (huid: string, tag: string): string => `${huid} is already on ${tag}.`;
