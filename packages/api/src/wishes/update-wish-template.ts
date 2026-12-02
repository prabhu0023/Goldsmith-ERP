/**
 * Update Wish template (EP-33-S8, owner only): the message of an occasion is saved as a new
 * version (older versions are never changed) and registered with WhatsApp as
 * wish_<occasion>_v<n> through EP-12's createWhatsAppTemplate in the same transaction, so a
 * refusal by the provider, or WhatsApp not connected, stores nothing. Sends keep using the newest
 * approved version until Meta approves the new one. Audited as wish_template_changed with the
 * text and version before and after (S13 AC3).
 */
import {
  checkWishText,
  type contract,
  type WishOccasion,
  wishMetaBody,
  wishProviderTemplateName,
} from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import type { Handler } from '../pipeline/registry.js';
import type { WhatsAppProvider } from '../whatsapp/provider.js';
import { createWhatsAppTemplate } from '../whatsapp/templates.js';
const OCCASION_LABEL: Record<WishOccasion, string> = { birthday: 'Birthday', anniversary: 'Anniversary' };
export function createUpdateWishTemplate(provider: WhatsAppProvider | undefined): Handler<typeof contract.updateWishTemplate> {
  const register = createWhatsAppTemplate(provider);
  return async (tx, ctx, input) => {
    checkWishText(input.text);
    const { rows } = await tx.client.query<{ text: string; version: number }>(
      `select text, version from wish_templates
        where shop_id = $1 and occasion = $2
        order by version desc
        limit 1
        for update`,
      [ctx.shop.shopId, input.occasion],
    );
    const latest = rows[0];
    const version = (latest?.version ?? 0) + 1;
    const name = wishProviderTemplateName(input.occasion, version);
    await register(tx, ctx, { name, purpose: 'wish', language: 'en', body: wishMetaBody(input.text), examples: ['Priya'] });
    await tx.client.query(
      `insert into wish_templates (shop_id, occasion, text, version, provider_template_name, edited_by, edited_at)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [ctx.shop.shopId, input.occasion, input.text, version, name, ctx.by.id, ctx.at],
    );
    await auditChange(tx, ctx, {
      kind: 'wish_template_changed',
      entityType: 'wish_template',
      entityId: input.occasion,
      summary: `${OCCASION_LABEL[input.occasion]} wish message saved as version ${version}`,
      before: latest ? { text: latest.text, version: latest.version } : null,
      after: { text: input.text, version },
    });
    return { ok: true, version };
  };
}
