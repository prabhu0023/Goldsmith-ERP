import type { OperationInput, OperationResult } from '@goldsmith/shared';
import { defineAction } from '../../query/action-controller';
import { defineQuery } from '../../query/query-client';
/** One row of "Coming up" as List Wishes queue answers it (EP-33-S3). */
export type QueueItem = OperationResult<'listWishesQueue'>['items'][number];
export type WishSetup = OperationResult<'readWishSetup'>;
export type SentWish = OperationResult<'listSentWishes'>['items'][number];
export type SendWishResult = OperationResult<'sendWishes'>['results'][number];
export type WishSlot = 1 | 2;
/** Today's and tomorrow's birthdays and anniversaries; refetched on "Setting changed" (the consent line follows the switch). */
export const queueQuery = defineQuery({ op: 'listWishesQueue', input: {} });
/** The wish senders and the message per occasion (EP-33-S7, S8). */
export const setupQuery = defineQuery({ op: 'readWishSetup', input: {} });
/** Today's sent wishes with their delivery state (EP-33-S12). */
export const sentQuery = defineQuery({ op: 'listSentWishes', input: {} });
/** The message as one customer reads it, from one sender (EP-33-S11). */
export const previewQuery = (input: OperationInput<'readWishPreview'>) => defineQuery({ op: 'readWishPreview', input });
export const sendWishesAction = defineAction({
  op: 'sendWishes',
  affects: () => [{ op: 'listWishesQueue' }, { op: 'listSentWishes' }, { op: 'listWishesDueToday' }],
});
export const updateWishTemplateAction = defineAction({
  op: 'updateWishTemplate',
  affects: () => [{ op: 'readWishSetup' }, { op: 'readWishPreview' }],
});
export const updateWishSendersAction = defineAction({
  op: 'updateWishSenders',
  affects: () => [{ op: 'readWishSetup' }, { op: 'listWishesQueue' }, { op: 'readWishPreview' }],
});
/** A row is one customer and one occasion. */
export const rowKey = (row: Pick<QueueItem, 'customerId' | 'occasion'>): string => `${row.customerId}:${row.occasion}`;
/** "09:00" from "2026-10-01T09:00:00.000+05:30" (the shop's clock, as the server sent it). */
export const localHHMM = (atLocal: string | null): string | null => (atLocal ? atLocal.slice(11, 16) : null);
/** The line under a sent wish: "sent 09:00 · delivered", "failed · <reason>" (EP-33-S12 AC1, AC2). */
export function sentStatusLine(wish: { status: SentWish['status']; sentAtLocal: string | null; failureReason: string | null }): string {
  if (wish.status === 'failed') return `failed · ${wish.failureReason ?? 'not sent'}`;
  if (wish.status === 'queued') return 'queued to send';
  const time = localHHMM(wish.sentAtLocal);
  const sent = time ? `sent ${time}` : 'sent';
  return wish.status === 'delivered' ? `${sent} · delivered` : sent;
}
/** One sentence per item of a send, with the server's message (EP-33-S4 AC2, S5 AC3). */
export function sendOutcomeLine(result: SendWishResult, name: string): string {
  if (result.outcome === 'queued') return `${name}: queued to send.`;
  return `${name}: ${result.message ?? result.outcome}`;
}
/** The wish slots a person may send from: switched on and set (EP-33-S7 AC5 hides the rest). */
export function activeSlots(setup: WishSetup): { slot: WishSlot; label: string; isDefault: boolean }[] {
  return setup.senders.identities
    .filter((i): i is typeof i & { wishSlot: WishSlot } => i.wishSlot !== null && i.active)
    .sort((a, b) => a.wishSlot - b.wishSlot)
    .map((i) => ({ slot: i.wishSlot, label: i.wishDisplayName ?? i.name, isDefault: i.isDefault }));
}
