/**
 * Read Broadcast preview (EP-34-S6): the message as one real recipient reads it. The sample is the
 * first opted-in customer of the audience as resolved now (the same rule a send uses, S2); the
 * text is filled with fillBroadcastName, the function the send uses. With nobody opted in the name
 * is "Customer" and nobodyWillReceive is true. It returns one first name, never a phone or a
 * list, and writes nothing (S6 AC5). waitingForApproval is true while the Meta template this draft
 * would send (the pieces variant when pieces are attached) is not approved.
 */
import {
  type Audience,
  BROADCAST_PLACEHOLDER_NAME,
  BROADCAST_SENDER_NAME,
  type contract,
  fillBroadcastName,
  wishFirstName,
} from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
import { countAudiences, firstReachable } from './audience.js';
import { approvalsOf, attachedPieces, readBroadcastRow, templateById, variantName } from './broadcast-store.js';

export const readBroadcastPreview: Handler<typeof contract.readBroadcastPreview> = async (tx, ctx, input) => {
  const draft = await readBroadcastRow(tx.client, ctx.shop, input.broadcastId);
  const audience = draft.audience as Audience | null;
  const template = draft.template_id === null ? undefined : await templateById(tx.client, ctx.shop, draft.template_id);
  const hasPieces = (await attachedPieces(tx.client, ctx.shop, draft.id)).length > 0;
  const variant = template ? variantName(template, hasPieces) : null;
  const approvals = await approvalsOf(tx.client, ctx.shop, [variant]);
  const sample = audience === null ? undefined : await firstReachable(tx.client, ctx.shop, audience);
  const counts = audience === null ? [] : await countAudiences(tx.client, ctx.shop);
  const reachable = counts.find((c) => c.audience === audience)?.reachable ?? 0;
  const name = sample?.name ?? BROADCAST_PLACEHOLDER_NAME;
  return {
    ok: true,
    senderName: BROADCAST_SENDER_NAME,
    text: fillBroadcastName(draft.message ?? '', name),
    firstName: wishFirstName(name),
    reachable,
    hasPieces,
    waitingForApproval: variant === null || approvals.get(variant) !== 'approved',
    nobodyWillReceive: reachable === 0,
  };
};
