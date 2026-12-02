/**
 * Read Wish preview (EP-33-S11): the message a customer would read for an occasion today or
 * tomorrow, filled with their first name by fillWishName (the send puts the same wishFirstName
 * into {{1}} of the body made by wishMetaBody), from the version the sends use (the newest
 * approved one; the newest version while none is approved), and the sender name for the chosen
 * or the default slot. Writes nothing (S11 AC4); allowed for a customer who is not opted in.
 */
import {
  addShopDays,
  type contract,
  DomainError,
  fillWishName,
  monthDayOf,
  shopDate,
  WISH_MESSAGES,
  wishFirstName,
} from '@goldsmith/shared';
import { NotFoundError, ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { latestApprovedTemplate, latestTemplate, wishSlots } from './wish-store.js';
export const readWishPreview: Handler<typeof contract.readWishPreview> = async (tx, ctx, input) => {
  const { rows } = await tx.client.query<{ name: string; dob: string | null; anniversary: string | null; status: string }>(
    `select name, dob::text as dob, anniversary::text as anniversary, status
       from customers where shop_id = $1 and code = $2`,
    [ctx.shop.shopId, input.customerId],
  );
  const customer = rows[0];
  if (customer?.status !== 'active') throw new NotFoundError('Customer', input.customerId);
  const on = input.occasion === 'birthday' ? customer.dob : customer.anniversary;
  const today = shopDate(ctx.at.getTime());
  const due = [today, addShopDays(today, 1)].some((day) => {
    if (on === null) return false;
    const a = monthDayOf(on);
    const b = monthDayOf(day);
    return a.month === b.month && a.day === b.day;
  });
  if (!due) throw new ValidationError('occasion', `${customer.name} has no ${input.occasion} today or tomorrow.`);
  const approved = await latestApprovedTemplate(tx.client, ctx.shop, input.occasion);
  const template = approved ?? (await latestTemplate(tx.client, ctx.shop, input.occasion));
  if (!template) throw new NotFoundError('Wish message for', input.occasion);
  const slots = await wishSlots(tx.client, ctx.shop);
  let senderName: string | null = null;
  if (input.senderSlot !== undefined) {
    const slot = slots.find((s) => s.wish_sender_slot === input.senderSlot);
    if (!slot?.active) throw new DomainError(WISH_MESSAGES.slotInactive(input.senderSlot));
    senderName = slot.wish_display_name ?? slot.display_name;
  } else {
    const slot = slots.find((s) => s.wish_default && s.active);
    senderName = slot ? (slot.wish_display_name ?? slot.display_name) : null;
  }
  return {
    ok: true,
    text: fillWishName(template.text, customer.name),
    firstName: wishFirstName(customer.name),
    senderName,
    templateVersion: template.version,
    waitingForApproval: approved === undefined,
  };
};
