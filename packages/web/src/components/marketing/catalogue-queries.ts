import { fmtAuditTime, type OperationInput, type OperationResult, SHOWCASE_LINK_DAYS, SHOWCASE_MAX_PIECES } from '@goldsmith/shared';
import { defineAction } from '../../query/action-controller';
import { defineQuery } from '../../query/query-client';
import { droppedTags } from './broadcast-queries';

/**
 * The reads, actions and sentences of the Catalogue share screen (EP-34-S12, S13). The total, the
 * "no price shown" line and every refusal come from the server; the sentences here only put them
 * in words. No price anywhere.
 */
export type ShowcaseDraft = OperationResult<'readShowcaseDraft'>;
export type ShowcasePiece = ShowcaseDraft['pieces'][number];
export type OptedInCustomer = OperationResult<'listOptedInCustomers'>['items'][number];
export type ShowcaseTarget = OperationInput<'sendShowcase'>['to'];
export const CATALOGUE_PAGE_SIZE = 12;
export const CUSTOMER_PAGE_SIZE = 8;
export { SHOWCASE_MAX_PIECES };

/** The showcase being built; with none yet (`null`) it is not fetched. */
export const showcaseQuery = (showcaseId: string | null) =>
  defineQuery({ op: 'readShowcaseDraft', input: { showcaseId: showcaseId ?? '' }, enabled: showcaseId !== null });

const showcaseRef = (input: { showcaseId: string }) => ({ op: 'readShowcaseDraft', input: { showcaseId: input.showcaseId } });
export const createShowcaseAction = defineAction({ op: 'createShowcaseDraft' });
export const updateShowcaseAction = defineAction({ op: 'updateShowcaseDraft', affects: (input) => [showcaseRef(input)] });
export const sendShowcaseAction = defineAction({
  op: 'sendShowcase',
  affects: (input) => [showcaseRef(input), { op: 'countAudience' }],
});

/** Copy a link and Revoke link (EP-34-S14a): the draft is read again, because a new link moves its version on. */
export const createShowcaseLinkAction = defineAction({ op: 'createShowcaseLink', affects: (input) => [showcaseRef(input)] });
export const revokeShowcaseLinkAction = defineAction({ op: 'revokeShowcaseLink', affects: (input) => [showcaseRef(input)] });
export const LINK_COPIED = 'Link copied';
export const LINK_REVOKED = 'Link revoked. It no longer opens.';
/** Said when the browser would not copy: the address is shown to copy by hand. */
export const LINK_COPY_FAILED = 'The link could not be copied. Copy it from the box below.';
export const linkHelp = `Anyone with the link sees the pieces that are still in stock, with photos and pure gold. It stops working after ${SHOWCASE_LINK_DAYS} days or when you revoke it.`;
/** "Link open until 28 Mar 2026, 11:30 IST": the expiry in shop time. */
export const linkExpiryLine = (expiresAt: string): string => `Link open until ${fmtAuditTime(expiresAt)}`;
/** True while the server says a link is open: made, not revoked and not past its end (the server's time). */
export const linkIsLive = (draft: Pick<ShowcaseDraft, 'linkExpiresAt' | 'linkRevokedAt'>, serverNow: number): boolean =>
  draft.linkExpiresAt !== null && draft.linkRevokedAt === null && Date.parse(draft.linkExpiresAt) > serverNow;
/** A weight such as "20 to 50", "20-50 g" or "20.5 - 30": grams, at most four decimals. */
const WEIGHT_RANGE = /^(\d{1,4}(?:\.\d{1,4})?)\s*(?:-|–|to)\s*(\d{1,4}(?:\.\d{1,4})?)\s*g?$/i;
const fourDecimals = (grams: string): string => Number(grams).toFixed(4);

/**
 * The listShareablePieces filters for what was typed in "filter by style, collection, weight, tag":
 * a range of grams becomes the weight filters, anything else is the server's search term (name,
 * style, collection or tag). Nothing is filtered in the browser.
 */
export function catalogueInput(term: string): Omit<OperationInput<'listShareablePieces'>, 'cursor'> {
  const text = term.trim();
  const range = WEIGHT_RANGE.exec(text);
  if (range) {
    const [min, max] = [fourDecimals(range[1]), fourDecimals(range[2])];
    if (Number(min) <= Number(max)) return { pageSize: CATALOGUE_PAGE_SIZE, minWeightG: min, maxWeightG: max };
  }
  return { pageSize: CATALOGUE_PAGE_SIZE, ...(text ? { q: text } : {}) };
}

/** The opted-in customer search; an empty box lists everyone opted in. */
export function customerInput(term: string): Omit<OperationInput<'listOptedInCustomers'>, 'cursor'> {
  const q = term.trim();
  return { pageSize: CUSTOMER_PAGE_SIZE, ...(q ? { q } : {}) };
}

const pieces = (n: number): string => `${n} ${n === 1 ? 'piece' : 'pieces'}`;
/** "PICK FROM WHAT IS IN STOCK · 4 CHOSEN" is set in capitals by the label; this is its text. */
export const pickHeading = (chosen: number): string => `Pick from what is in stock · ${chosen} chosen`;
/** "A showcase of 4 pieces" (EP-34-S12 AC1). */
export const showcaseLine = (n: number): string => `A showcase of ${pieces(n)}`;
/** "172.7800 g of pure gold across them · no price shown" (EP-34-S12 AC1); the total and the line come from the server. */
export const pureGoldLine = (totalPureGoldG: string, noPriceLine: string): string => `${totalPureGoldG} g of pure gold across them · ${noPriceLine}`;
/** The empty socket under a piece card (EP-34-S12 AC3, AC4): it stays empty whether pricing is on or off. */
export const EMPTY_VALUE_LINE = 'price added here once pricing is on';
/** The card's second line: "22K · Kundan · Festive Bridal". */
export const cardFacts = (p: Pick<ShowcasePiece, 'purity' | 'style' | 'collection'>): string =>
  [p.purity, p.style, p.collection].filter((f): f is string => f !== null && f !== '').join(' · ');
/** "TAG-8841 was sold just now and was taken off this showcase." (EP-34-S8). */
export const removedLine = (tag: string): string => `${tag} was sold just now and was taken off this showcase.`;
export { droppedTags };
/** The answer after a send: the server has queued it; replies become leads (EP-34-S9). */
export const sentLine = (n: number, to: string): string => `A showcase of ${pieces(n)} is on its way to ${to}. Replies land in the lead inbox.`;
/** The route params the piece drawer's "Share" opens `catalogue` with (EP-34-S13 AC5). */
export const shareParams = (tag: string): Record<string, string> => ({ pieceId: tag, mode: 'one' });
/** The piece a `catalogue` route starts a one-person showcase with; null when it was opened plainly. */
export const startPieceOf = (params: Record<string, string> | undefined): string | null =>
  params?.mode === 'one' && params.pieceId ? params.pieceId : null;
