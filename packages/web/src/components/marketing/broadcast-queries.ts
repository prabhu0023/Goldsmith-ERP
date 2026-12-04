import { type Audience, BROADCAST_MAX_PIECES, BROADCAST_MESSAGES, type OperationInput, type OperationResult } from '@goldsmith/shared';
import { defineAction } from '../../query/action-controller';
import { defineQuery } from '../../query/query-client';
/**
 * The reads, actions and sentences of the Broadcast screen (EP-34-S3 to S11, S15). Every number and
 * refusal comes from the server; the sentences here only put them in words. No price anywhere.
 */
export type AudienceCount = OperationResult<'countAudience'>['audiences'][number];
export type BroadcastTemplate = OperationResult<'listBroadcastTemplates'>['items'][number];
export type BroadcastDraft = OperationResult<'readBroadcastDraft'>;
export type DraftPiece = BroadcastDraft['pieces'][number];
export type BroadcastPreview = OperationResult<'readBroadcastPreview'>;
export type BroadcastStatus = OperationResult<'readBroadcastStatus'>;
export type ShareablePiece = OperationResult<'listShareablePieces'>['items'][number];
export const PICKER_PAGE_SIZE = 20;
/** Opted-in and skipped counts of everyone and each group (EP-34-S3). */
export const audienceQuery = defineQuery({ op: 'countAudience', input: {} });
/** The message templates and whether WhatsApp approved each (EP-34-S4). */
export const templatesQuery = defineQuery({ op: 'listBroadcastTemplates', input: {} });
/** The shop's newest broadcast that left the draft state, so a scheduled or sent one can be reopened (EP-34-S10, S11). */
export const latestBroadcastQuery = (enabled: boolean) => defineQuery({ op: 'readLatestBroadcast', input: {}, enabled });
/** The three reads of one broadcast; with no broadcast yet (`null`) they are not fetched. */
export const draftQuery = (broadcastId: string | null) =>
  defineQuery({ op: 'readBroadcastDraft', input: { broadcastId: broadcastId ?? '' }, enabled: broadcastId !== null });
export const previewQuery = (broadcastId: string | null) =>
  defineQuery({ op: 'readBroadcastPreview', input: { broadcastId: broadcastId ?? '' }, enabled: broadcastId !== null });
export const statusQuery = (broadcastId: string | null) =>
  defineQuery({ op: 'readBroadcastStatus', input: { broadcastId: broadcastId ?? '' }, enabled: broadcastId !== null });
/** The listShareablePieces input for a search term; an empty term is left out. */
export function pickerInput(term: string): Omit<OperationInput<'listShareablePieces'>, 'cursor'> {
  const q = term.trim();
  return { pageSize: PICKER_PAGE_SIZE, ...(q ? { q } : {}) };
}
const draftRefs = (input: { broadcastId: string }) => [
  { op: 'readBroadcastDraft', input: { broadcastId: input.broadcastId } },
  { op: 'readBroadcastPreview', input: { broadcastId: input.broadcastId } },
];
export const createDraftAction = defineAction({ op: 'createBroadcastDraft' });
export const updateDraftAction = defineAction({ op: 'updateBroadcastDraft', affects: (input) => draftRefs(input) });
export const sendBroadcastAction = defineAction({
  op: 'sendBroadcast',
  affects: (input) => [
    ...draftRefs(input),
    { op: 'readBroadcastStatus', input: { broadcastId: input.broadcastId } },
    { op: 'readLatestBroadcast' },
    { op: 'countAudience' },
  ],
});
export const scheduleBroadcastAction = defineAction({ op: 'scheduleBroadcast', affects: (input) => [...draftRefs(input), { op: 'readLatestBroadcast' }] });
export const cancelScheduleAction = defineAction({ op: 'cancelScheduledBroadcast', affects: (input) => [...draftRefs(input), { op: 'readLatestBroadcast' }] });
export const ageingDraftAction = defineAction({ op: 'createBroadcastFromAgeingAlert' });
const customers = (n: number): string => `${n} ${n === 1 ? 'customer' : 'customers'}`;
/** The chip: "VIP Bridal · 86", "Everyone · 210" (EP-34-S3 AC1). */
export const chipLabel = (audience: Audience, reachable: number): string => `${audience === 'All' ? 'Everyone' : audience} · ${reachable}`;
/** The line under the chips (EP-34-S3 AC2, AC3). */
export function audienceLine(reachable: number, skipped: number): string {
  if (reachable === 0) {
    return skipped > 0 ? `${BROADCAST_MESSAGES.nobodyOptedIn} · ${skipped} skipped, not opted in` : BROADCAST_MESSAGES.nobodyOptedIn;
  }
  if (skipped === 0) return `${customers(reachable)} · all opted in to WhatsApp`;
  return `${customers(reachable)} opted in · ${skipped} skipped, not opted in`;
}
/** "Going to 86 opted-in VIP Bridal customers" (EP-34-S7 AC1). */
export function goingToLine(audience: Audience, reachable: number): string {
  const noun = reachable === 1 ? 'customer' : 'customers';
  return `Going to ${reachable} opted-in ${audience === 'All' ? '' : `${audience} `}${noun}`;
}
/** "3 attached". */
export const attachedLine = (n: number): string => `${n} attached`;
/** "84 delivered · 61 opened" (EP-34-S11 AC1). */
export const deliveredLine = (delivered: number, opened: number): string => `${delivered} delivered · ${opened} opened`;
/** "16 replied". */
export const repliedLine = (replied: number): string => `${replied} replied`;
/** "TAG-8841 was sold just now and was taken off this broadcast." (EP-34-S8 AC1). */
export const removalLine = (tag: string): string => `${tag} was sold just now and was taken off this broadcast.`;
/** The tags in `before` that are not in `after`: the pieces a refetch dropped (EP-34-S8). */
export const droppedTags = (before: readonly string[], after: readonly string[]): string[] => before.filter((t) => !after.includes(t));
/** The aged pieces the draft could not carry (EP-34-S15 AC2). */
export function leftOutLine(tags: readonly string[]): string | null {
  if (tags.length === 0) return null;
  return `${tags.join(', ')} ${tags.length === 1 ? 'was' : 'were'} left out: a broadcast carries at most ${BROADCAST_MAX_PIECES} pieces.`;
}
/** One line per failure reason: "2 · Number is not on WhatsApp". */
export const failedReasonLine = (reason: { reason: string; count: number }): string => `${reason.count} · ${reason.reason}`;
/** The count of the status panel when something failed, else null. */
export const failedLine = (failed: number): string | null => (failed > 0 ? `${failed} failed` : null);
/** Up to two capital letters for a name's round badge. */
export const initialsOf = (name: string): string =>
  name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w))
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
/** The route params an ageing alert's "Push on WhatsApp" carries: only their presence matters (EP-34-S15). */
export const arrivedFromAgeingAlert = (params: Record<string, string> | undefined): boolean => params?.pieceIds !== undefined;
