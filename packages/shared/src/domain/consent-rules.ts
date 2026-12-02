/**
 * Consent rules shared by web and api (EP-39-S5). An inbound WhatsApp message is an opt-out when
 * the whole message, trimmed and ignoring case, is one of the configured opt-out words ("STOP"
 * until the word list is decided, FU-101). A sentence that only contains a word is not one.
 */
export const DEFAULT_OPT_OUT_WORDS = ['STOP'] as const;

export function isOptOutReply(text: string, words: readonly string[]): boolean {
  const said = text.trim().toLowerCase();
  if (said === '') return false;
  return words.some((word) => word.trim().toLowerCase() === said);
}
