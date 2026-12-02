/**
 * The `email-intake` job (EP-29-S2, S4 email half, S12 AC1): one SES-received email, read from S3
 * after the webhook answered, becomes a lead through the channel-neutral intake.
 *
 *   1. The raw MIME is read from the payload's bucket and key and parsed with postal-mime.
 *   2. The provider message id is SES's message id (one per SES delivery, so a redelivered SNS
 *      notification finds the same inbound_messages row); the Message-ID header (without <>) is
 *      the email message id, so a second delivery of the same email is its own row linked to the
 *      first as a duplicate (S12 AC1). The thread is the first References id, else In-Reply-To,
 *      else the Message-ID.
 *   3. The message text is the text/plain part, else the HTML part with tags removed and white
 *      space collapsed (reading 6). The sender is the From address and display name.
 *   4. Each attachment is stored through EP-09 Create Inbound file, keyed
 *      `<Message-ID or SES id>:<index>` (one file per attachment however often it arrives, S4 AC4);
 *      a refused file is an inboundNotKeptNote and the lead is still made (S4 AC3); without file
 *      storage each attachment gets the EP-12 storage-off note.
 *   5. SES's verdicts (review 2026-12-03): on virus FAIL no attachment is stored and each gets
 *      VIRUS_NOTE; on spam FAIL the lead gets SPAM_NOTE; on SPF or DKIM FAIL it gets
 *      UNVERIFIED_SENDER_NOTE. The lead is still made, and staff can close it as Not an order.
 *   6. intakeInboundMessage runs in the job's transaction with the SES receive time as the
 *      arrival (S2 AC2).
 * The log holds ids and codes only, never the subject, text or an address.
 */
import PostalMime, { type Address } from 'postal-mime';
import type pg from 'pg';
import { z } from 'zod';
import { SYSTEM_ACTORS } from '../audit/audit-writer.js';
import { type InboundFileDeps, inboundNotKeptNote, storeInboundFile } from '../files/inbound-file.js';
import type { JobDefinition } from '../jobs/job-definition.js';
import { intakeInboundMessage } from '../leads/intake.js';
import { STORAGE_OFF_NOTE } from '../whatsapp/inbound.js';
import type { EmailSource } from './email-source.js';
import { EMAIL_INTAKE_JOB, EMAIL_INTAKE_MAX_ATTEMPTS } from './email-webhook-router.js';
export interface EmailIntakeJobDeps {
  pool: pg.Pool;
  source: EmailSource;
  /** EP-09 file storage; unset means attachments are not kept (a note says so). */
  files?: Omit<InboundFileDeps, 'pool'>;
  /** Gets ids and codes only. */
  log?: (line: string) => void;
}
const verdictStatus = z.string().nullable().default(null);
const payloadSchema = z.object({
  bucket: z.string().min(1),
  key: z.string().min(1),
  sesMessageId: z.string().min(1),
  receivedAt: z.iso.datetime({ offset: true }),
  // A job scheduled before verdicts were read has none.
  verdicts: z
    .object({ virus: verdictStatus, spam: verdictStatus, spf: verdictStatus, dkim: verdictStatus })
    .default({ virus: null, spam: null, spf: null, dkim: null }),
});
/** The line put on the lead for each attachment of an email SES found a virus in. */
export const VIRUS_NOTE = inboundNotKeptNote('the mail server found a virus in this email.');
/** The line put on the lead of an email SES marked as spam. */
export const SPAM_NOTE = 'The mail server marked this email as possible spam.';
/** The line put on the lead of an email whose sender SES could not verify (SPF or DKIM failed). */
export const UNVERIFIED_SENDER_NOTE = 'The mail server could not verify the sender of this email.';
const FAIL = 'FAIL';
/** The ids in a References / In-Reply-To / Message-ID header, without the angle brackets. */
function headerIds(value: string | undefined): string[] {
  if (value === undefined) return [];
  const bracketed = [...value.matchAll(/<([^<>\s]+)>/g)].map((m) => m[1]);
  if (bracketed.length > 0) return bracketed;
  return value.split(/\s+/).filter((id) => id !== '');
}
const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
/** HTML as plain text: style and script dropped, tags removed, common entities decoded, white space collapsed. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (_m, name: string) => ENTITIES[name])
    .replace(/\s+/g, ' ')
    .trim();
}
const nonEmpty = (text: string | undefined): string | null => {
  const trimmed = text?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
};
/** The first mailbox of a From header (a group's first member). */
function mailboxOf(address: Address | undefined): { address: string | null; name: string | null } {
  const box = address?.group ? address.group[0] : address;
  return { address: nonEmpty(box?.address)?.toLowerCase() ?? null, name: nonEmpty(box?.name) };
}
const EXTENSIONS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
const asBuffer = (content: ArrayBuffer | Uint8Array | string): Buffer =>
  typeof content === 'string' ? Buffer.from(content) : Buffer.from(content instanceof Uint8Array ? content : new Uint8Array(content));
export function emailIntakeJob(deps: EmailIntakeJobDeps): JobDefinition {
  const log = deps.log ?? console.log;
  return {
    name: EMAIL_INTAKE_JOB,
    label: SYSTEM_ACTORS.emailIntake,
    schedule: { kind: 'delay' },
    maxAttempts: EMAIL_INTAKE_MAX_ATTEMPTS,
    async handler(tx, ctx) {
      const parsed = payloadSchema.safeParse(ctx.payload);
      if (!parsed.success) {
        log(`[email] intake job ${ctx.runCode} has a payload it cannot read; skipped`);
        return;
      }
      const { bucket, key, sesMessageId, receivedAt, verdicts } = parsed.data;
      const virus = verdicts.virus === FAIL;
      // A read failure throws, so the job is tried again.
      const raw = await deps.source.fetchRaw(bucket, key);
      const email = await PostalMime.parse(raw);
      const emailMessageId = headerIds(email.messageId)[0] ?? null;
      const threadId = headerIds(email.references)[0] ?? headerIds(email.inReplyTo)[0] ?? emailMessageId;
      const from = mailboxOf(email.from);
      const text = nonEmpty(email.text) ?? (email.html === undefined ? null : nonEmpty(htmlToText(email.html)));
      const fileCodes: string[] = [];
      const notKeptNotes: string[] = [];
      const keyBase = emailMessageId ?? sesMessageId;
      for (const [index, attachment] of email.attachments.entries()) {
        if (virus) {
          notKeptNotes.push(VIRUS_NOTE);
          continue;
        }
        if (!deps.files) {
          notKeptNotes.push(STORAGE_OFF_NOTE);
          continue;
        }
        const stored = await storeInboundFile({ ...deps.files, pool: deps.pool }, ctx.shop, {
          channel: 'email',
          messageKey: `${keyBase}:${index}`,
          bytes: asBuffer(attachment.content),
          originalName: nonEmpty(attachment.filename ?? undefined) ?? `email-attachment-${index + 1}.${EXTENSIONS[attachment.mimeType] ?? 'bin'}`,
        });
        if (stored.kept) fileCodes.push(stored.fileId);
        else notKeptNotes.push(inboundNotKeptNote(stored.reason));
      }
      if (verdicts.spam === FAIL) notKeptNotes.push(SPAM_NOTE);
      if (verdicts.spf === FAIL || verdicts.dkim === FAIL) notKeptNotes.push(UNVERIFIED_SENDER_NOTE);
      // The inbound row needs a sender; an email without a From address is kept under SES's id.
      const senderAddress = from.address ?? nonEmpty(email.returnPath)?.toLowerCase() ?? `unknown:${sesMessageId}`;
      const { leadCode, duplicate } = await intakeInboundMessage(tx, ctx.shop, ctx.now, {
        channel: 'email',
        providerMessageId: sesMessageId,
        emailMessageId,
        threadId,
        senderPhone: null,
        senderAddress,
        // The lead's customer name is the From display name, else the address (reading 6).
        senderName: from.name ?? senderAddress,
        subject: nonEmpty(email.subject),
        receivedAt: new Date(receivedAt),
        text,
        fileCodes,
        notKeptNotes,
        repliedToOutboundCode: null,
      });
      if (virus) log(`[email] message ${sesMessageId}: virus verdict FAIL, ${email.attachments.length} attachment(s) not stored`);
      log(`[email] message ${sesMessageId} handed to lead intake as ${leadCode}${duplicate ? ' (a copy)' : ''}`);
    },
  };
}
