/**
 * Update Sender identities (EP-33-S7, owner only): up to two EP-12 sender numbers take wish
 * slots 1 and 2, each with the name the shop shows on wishes and an on/off switch, and one
 * switched-on slot is the default. The save carries the senders version it read; a stale one is
 * refused (409) so two owners do not overwrite each other. An unknown number or a repeated slot
 * is a validation error and nothing changes. Audited as wish_sender_changed with the slots
 * before and after (names only, never a phone).
 */
import { type contract, WISH_MESSAGES } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { auditNoChange } from '../audit/audited-operation.js';
import { ApiError, ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { unknownSenderSentence } from '../whatsapp/sender-identities.js';
import { type SenderRow, senderRows, sendersVersion } from './wish-setup.js';
interface SlotView {
  slot: 1 | 2;
  identity: string;
  displayName: string;
  active: boolean;
  isDefault: boolean;
}
function slotsOf(rows: readonly SenderRow[]): SlotView[] {
  return rows
    .filter((r): r is SenderRow & { wish_sender_slot: 1 | 2 } => r.wish_sender_slot !== null)
    .map((r) => ({
      slot: r.wish_sender_slot,
      identity: r.display_name,
      displayName: r.wish_display_name ?? r.display_name,
      active: r.active,
      isDefault: r.wish_default,
    }))
    .sort((a, b) => a.slot - b.slot);
}
const describe = (slots: readonly SlotView[]): string =>
  slots.length === 0
    ? 'no wish senders'
    : slots
        .map((s) => `slot ${s.slot} ${s.displayName} on ${s.identity}${s.isDefault ? ' (default)' : ''}${s.active ? '' : ' (off)'}`)
        .join(', ');
export const updateWishSenders: Handler<typeof contract.updateWishSenders> = async (tx, ctx, input) => {
  const slotNumbers = input.slots.map((s) => s.slot);
  if (new Set(slotNumbers).size !== slotNumbers.length) throw new ValidationError('slots', 'Each sender slot can be set once.');
  const identities = input.slots.map((s) => s.identity);
  if (new Set(identities).size !== identities.length) {
    throw new ValidationError('slots', 'One WhatsApp number can hold one sender slot.');
  }
  const rows = await senderRows(tx.client, ctx.shop, true);
  if (sendersVersion(rows) !== input.version) throw new ApiError('conflict', WISH_MESSAGES.sendersStale);
  const byName = new Map(rows.map((r) => [r.display_name, r]));
  const unknown = input.slots.find((s) => !byName.has(s.identity));
  if (unknown) throw new ValidationError('slots', unknownSenderSentence(unknown.identity));
  if (input.slots.some((s) => s.active) && !input.slots.some((s) => s.slot === input.defaultSlot && s.active)) {
    throw new ValidationError('defaultSlot', WISH_MESSAGES.defaultNotActive);
  }
  const before = slotsOf(rows);
  const after: SlotView[] = input.slots
    .map((s) => ({
      slot: s.slot,
      identity: s.identity,
      displayName: s.displayName,
      active: s.active,
      isDefault: s.slot === input.defaultSlot,
    }))
    .sort((a, b) => a.slot - b.slot);
  if (JSON.stringify(before) === JSON.stringify(after)) {
    auditNoChange(tx.client);
    return { ok: true, version: input.version };
  }
  // Clear every slot first, so the unique slot and default indexes hold while the rows move.
  await tx.client.query(
    `update whatsapp_sender_identities
        set wish_sender_slot = null, wish_default = false, wish_display_name = null, updated_at = $2
      where shop_id = $1 and wish_sender_slot is not null`,
    [ctx.shop.shopId, ctx.at],
  );
  for (const s of after) {
    await tx.client.query(
      `update whatsapp_sender_identities
          set wish_sender_slot = $3, wish_display_name = $4, active = $5, wish_default = $6, updated_at = $7
        where shop_id = $1 and id = $2`,
      [ctx.shop.shopId, byName.get(s.identity)?.id, s.slot, s.displayName, s.active, s.isDefault, ctx.at],
    );
  }
  await auditChange(tx, ctx, {
    kind: 'wish_sender_changed',
    entityType: 'wish_sender',
    entityId: 'senders',
    summary: `Wish senders: ${describe(after)}`,
    before: { slots: before },
    after: { slots: after },
  });
  return { ok: true, version: sendersVersion(await senderRows(tx.client, ctx.shop)) };
};
