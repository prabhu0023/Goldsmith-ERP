/**
 * Scrap (EP-27): the rules and sentences the server and the screens share. A scrap request asks the
 * owner to melt a piece; the typed reason is at least three characters once trimmed.
 */
export const SCRAP_REASON_MIN = 3;
export const SCRAP_MESSAGES = {
  notInStock: (tag: string) => `${tag} is not in stock.`,
  sayWhy: 'Say why it should be scrapped.',
  alreadyDecided: 'This request is already decided.',
} as const;
