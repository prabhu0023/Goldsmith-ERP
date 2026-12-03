/**
 * How an edit token reaches the owner (EP-25-S5). In whatsapp mode the token goes out as the
 * approved `edit_token` template through the EP-12 outbound service, to the phone on the signed-in
 * owner's own user record, with the digits as a secret value: the stored message keeps only
 * `{ ref: <token id> }` (EP-12-S11) and the idempotency key is per token record. The dev stub
 * keeps sends in memory and logs the edit code and a masked phone only; disabled always fails.
 * No sender logs or returns the digits.
 */
import type pg from 'pg';
import { maskPhone } from '../auth/mask.js';
import type { ShopContext } from '../db/shop-context.js';
import { type OutboundDeps, sendTemplateMessage } from '../whatsapp/outbound.js';

export interface EditTokenMessage {
  /** The owner who agreed: the token goes to his own registered phone. */
  ownerUserId: string;
  tagNo: string;
  /** The edit's code (ED-102). */
  editCode: string;
  /** The plain token; in memory only. */
  digits: string;
  /** The edit_tokens id, stored in place of the digits. */
  tokenId: string;
}

export type EditTokenSendResult = { status: 'sent'; messageId: string } | { status: 'failed'; messageId: string | null };

export interface EditTokenSender {
  send(shop: ShopContext, message: EditTokenMessage): Promise<EditTokenSendResult>;
}

/** The WhatsApp template that carries the token; its last variable is secret (templates.ts). */
export const EDIT_TOKEN_TEMPLATE = 'edit_token';

export function whatsAppEditTokenSender(outbound: OutboundDeps): EditTokenSender {
  const log = outbound.log ?? console.log;
  return {
    async send(shop, m) {
      try {
        const result = await sendTemplateMessage(outbound, shop, {
          templateName: EDIT_TOKEN_TEMPLATE,
          recipient: { type: 'user', id: m.ownerUserId },
          params: [m.tagNo, { secret: m.digits, reference: m.tokenId }],
          idempotencyKey: `edit_token:${m.tokenId}`,
          source: { kind: 'edit_token', id: m.editCode, requestedByUserId: m.ownerUserId },
        });
        if (result.status === 'sent') return { status: 'sent', messageId: result.messageId };
        if (result.status === 'failed') return { status: 'failed', messageId: result.messageId };
        log(`[edit-token] ${m.editCode} not sent (${result.reason})`);
        return { status: 'failed', messageId: null };
      } catch {
        log(`[edit-token] ${m.editCode} not sent (error)`);
        return { status: 'failed', messageId: null };
      }
    },
  };
}

/** The development stub: every send succeeds and is kept here; the log has no digits. */
export class StubEditTokenSender implements EditTokenSender {
  readonly sent: EditTokenMessage[] = [];
  constructor(
    private readonly log: (line: string) => void = console.log,
    private readonly pool?: pg.Pool,
  ) {}
  async send(shop: ShopContext, m: EditTokenMessage): Promise<EditTokenSendResult> {
    this.sent.push({ ...m });
    let to = 'the owner';
    if (this.pool) {
      const { rows } = await this.pool.query<{ phone_e164: string | null }>('select phone_e164 from users where shop_id = $1 and id = $2', [
        shop.shopId,
        m.ownerUserId,
      ]);
      if (rows[0]?.phone_e164) to = maskPhone(rows[0].phone_e164);
    }
    this.log(`[edit-token stub] code for ${m.editCode} to ${to}`);
    return { status: 'sent', messageId: `stub-edit-token-${this.sent.length}` };
  }
}

/** No delivery configured: every send fails, so the owner is told the code could not be sent. */
export const disabledEditTokenSender: EditTokenSender = {
  async send() {
    return { status: 'failed', messageId: null };
  },
};
