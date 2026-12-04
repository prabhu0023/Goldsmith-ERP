/**
 * The provider call of a showcase sent to one person (EP-34-S13): the delayed job 'showcase-send',
 * one occurrence per showcase (run key: the SC code), scheduled by sendShowcase and due at
 * whatsappSendAt. The message goes through EP-12 sendTemplateMessage with the seeded `showcase`
 * template's pieces name; {{1}} is the first name and {{2}} the showcase link as a SECRET
 * parameter (the stored message keeps only the showcase code). The link is rebuilt from the derived
 * token (never read from a payload or column). Consent is read again at send (consentAtSend) and
 * again by EP-12 at the provider boundary. The provider key is `showcase:<SC code>:<CU code>`, so a
 * retry sends nothing twice. A refusal (template, consent, phone) is logged against the code and
 * not retried; a provider failure is rethrown so EP-10 retries with backoff. Without WhatsApp mode
 * nothing is sent. Logs hold codes only. An audience send does not use this job (it goes through
 * startBroadcast and `broadcast-send`).
 */
import { wishFirstName } from '@goldsmith/shared';
import { consentAtSend } from '../customers/consent-at-send.js';
import type { JobDefinition } from '../jobs/job-definition.js';
import { type OutboundDeps, sendTemplateMessage } from '../whatsapp/outbound.js';
import { deriveShowcaseToken, showcaseLinkUrl } from './showcase-link-token.js';
import { showcaseTemplate } from './showcase-store.js';
export const SHOWCASE_SEND_JOB = 'showcase-send';
export const SHOWCASE_SEND_MAX_ATTEMPTS = 5;
export interface ShowcaseSendDeps {
  /** EP-12's outbound service; unset when WhatsApp is not in whatsapp mode. */
  outbound?: OutboundDeps;
  log?: (line: string) => void;
  /** The showcase link key (showcaseLinkKey of SESSION_SECRET). */
  linkKey?: Buffer;
  appUrl: string;
}
interface ShowcaseJobRow {
  id: string;
  code: string;
  link_seq: number;
  customer_uuid: string;
  customer_code: string;
  customer_name: string;
}
export function showcaseSendJob(deps: ShowcaseSendDeps): JobDefinition {
  const log = deps.log ?? ((line: string) => console.log(line));
  return {
    name: SHOWCASE_SEND_JOB,
    label: 'showcase send',
    schedule: { kind: 'delay' },
    maxAttempts: SHOWCASE_SEND_MAX_ATTEMPTS,
    async handler(tx, ctx) {
      const code = typeof ctx.payload.showcaseId === 'string' ? ctx.payload.showcaseId : null;
      if (code === null) return;
      const requestedBy = typeof ctx.payload.requestedBy === 'string' ? ctx.payload.requestedBy : undefined;
      const { rows } = await tx.client.query<ShowcaseJobRow>(
        `select s.id, s.code, s.link_seq, c.id as customer_uuid, c.code as customer_code, c.name as customer_name
           from showcases s join customers c on c.shop_id = s.shop_id and c.id = s.customer_id
          where s.shop_id = $1 and s.code = $2 and s.sent_at is not null and s.revoked_at is null`,
        [ctx.shop.shopId, code],
      );
      const row = rows[0];
      if (!row) return;
      if (!deps.outbound) {
        log(`[showcase] ${code} not sent: WhatsApp is not connected`);
        return;
      }
      if (!deps.linkKey) throw new Error(`showcase ${code} has no link key`);
      const template = await showcaseTemplate(tx.client, ctx.shop);
      if (!template?.provider_template_name_with_pieces) {
        log(`[showcase] ${code} not sent: no showcase message`);
        return;
      }
      if (!(await consentAtSend(tx.client, ctx.shop, row.customer_code)).allowed) {
        log(`[showcase] ${code} not sent: opted out`);
        return;
      }
      const link = showcaseLinkUrl(deps.appUrl, deriveShowcaseToken(deps.linkKey, row.id, row.link_seq));
      const result = await sendTemplateMessage(deps.outbound, ctx.shop, {
        templateName: template.provider_template_name_with_pieces,
        recipient: { type: 'customer', id: row.customer_uuid },
        params: [wishFirstName(row.customer_name), { secret: link, reference: row.code }],
        idempotencyKey: `showcase:${row.code}:${row.customer_code}`,
        source: { kind: 'catalogue', id: row.code, requestedByUserId: requestedBy },
        finalAttempt: ctx.attempt >= SHOWCASE_SEND_MAX_ATTEMPTS,
      });
      if (result.status === 'sent') {
        log(`[showcase] ${code} sent`);
        return;
      }
      if (result.status === 'refused') {
        log(`[showcase] ${code} refused (${result.reason})`);
        return;
      }
      throw new Error(`showcase ${code} send failed: ${result.messageId}`);
    },
  };
}
