/**
 * Read Wish setup (EP-33-S7, S8): the shop's EP-12 sender numbers with their wish slots (by
 * display name; the phone is never returned) and the senders version a save sends back, and per
 * occasion the newest message version with its WhatsApp review state, the version the sends use
 * (the newest approved one) and who edited it.
 */
import { type contract, WISH_OCCASIONS, type WishOccasion } from '@goldsmith/shared';
import type pg from 'pg';
import type { ShopContext } from '../db/shop-context.js';
import type { Handler } from '../pipeline/registry.js';
import { latestApprovedTemplate } from './wish-store.js';
type Queryable = pg.Pool | pg.PoolClient;
export interface SenderRow {
  id: string;
  display_name: string;
  wish_sender_slot: 1 | 2 | null;
  wish_display_name: string | null;
  active: boolean;
  wish_default: boolean;
  version: number;
}
/** Every sender identity of the shop, slotted ones first; `lock` takes them `for update`. */
export async function senderRows(client: Queryable, shop: ShopContext, lock = false): Promise<SenderRow[]> {
  const { rows } = await client.query<SenderRow>(
    `select id, display_name, wish_sender_slot, wish_display_name, active, wish_default, version
       from whatsapp_sender_identities
      where shop_id = $1
      order by wish_sender_slot nulls last, display_name${lock ? '\n      for update' : ''}`,
    [shop.shopId],
  );
  return rows;
}
/** The senders version: the sum of the rows' versions, so any change to any row moves it. */
export const sendersVersion = (rows: readonly SenderRow[]): number => rows.reduce((n, r) => n + r.version, 0);
interface TemplateSetupRow {
  occasion: WishOccasion;
  text: string;
  version: number;
  status: 'pending' | 'approved' | 'rejected' | null;
  rejection_reason: string | null;
  edited_by: string | null;
  edited_at: Date;
}
export const readWishSetup: Handler<typeof contract.readWishSetup> = async (tx, ctx) => {
  const senders = await senderRows(tx.client, ctx.shop);
  const templates = [];
  for (const occasion of WISH_OCCASIONS) {
    const { rows } = await tx.client.query<TemplateSetupRow>(
      `select wt.occasion, wt.text, wt.version, t.status, t.rejection_reason, u.name as edited_by, wt.edited_at
         from wish_templates wt
         left join whatsapp_templates t on t.shop_id = wt.shop_id and t.name = wt.provider_template_name
         left join users u on u.shop_id = wt.shop_id and u.id = wt.edited_by
        where wt.shop_id = $1 and wt.occasion = $2
        order by wt.version desc
        limit 1`,
      [ctx.shop.shopId, occasion],
    );
    const latest = rows[0];
    if (!latest) continue;
    const sending = await latestApprovedTemplate(tx.client, ctx.shop, occasion);
    templates.push({
      occasion,
      text: latest.text,
      version: latest.version,
      approval: latest.status ?? ('not_registered' as const),
      rejectionReason: latest.rejection_reason,
      sendingVersion: sending?.version ?? null,
      sendingText: sending?.text ?? null,
      editedBy: latest.edited_by,
      editedAt: latest.edited_at.toISOString(),
    });
  }
  return {
    ok: true,
    senders: {
      version: sendersVersion(senders),
      identities: senders.map((s) => ({
        name: s.display_name,
        wishSlot: s.wish_sender_slot,
        wishDisplayName: s.wish_display_name,
        active: s.active,
        isDefault: s.wish_default,
      })),
    },
    templates,
  };
};
