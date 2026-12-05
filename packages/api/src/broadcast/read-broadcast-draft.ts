/**
 * Read Broadcast draft (EP-34-S5, S6): the audience, the template with its approval, the fixed
 * text, the attached pieces in order with their state now, the total pure gold and the version a
 * save must carry. A piece sold since it was attached still shows with its state until the send
 * drops it. No value field.
 */
import { type Audience, type contract, unitsToGrams } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
import { approvalsOf, attachedPieces, readBroadcastRow, templateById, templateView } from './broadcast-store.js';

export const readBroadcastDraft: Handler<typeof contract.readBroadcastDraft> = async (tx, ctx, input) => {
  const draft = await readBroadcastRow(tx.client, ctx.shop, input.broadcastId);
  const template = draft.template_id === null ? undefined : await templateById(tx.client, ctx.shop, draft.template_id);
  const approvals = await approvalsOf(tx.client, ctx.shop, [template?.provider_template_name ?? null]);
  const pieces = await attachedPieces(tx.client, ctx.shop, draft.id);
  return {
    ok: true,
    id: draft.code,
    status: draft.status,
    version: draft.version,
    audience: draft.audience as Audience | null,
    template: template ? templateView(template, approvals) : null,
    text: draft.message ?? '',
    pieces: pieces.map((p) => ({
      id: p.tag_no,
      name: p.name,
      purity: p.purity,
      pureGoldG: unitsToGrams(p.pure_units),
      photoFileId: p.photo_file_id,
      status: p.status,
    })),
    totalPureGoldG: unitsToGrams(pieces.reduce((n, p) => n + p.pure_units, 0)),
    scheduledFor: draft.status === 'scheduled' && draft.scheduled_for ? draft.scheduled_for.toISOString() : null,
  };
};
