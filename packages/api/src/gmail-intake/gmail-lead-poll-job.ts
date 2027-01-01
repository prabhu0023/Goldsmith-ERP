/**
 * The `gmail-lead-poll` job (Gmail lead automation, design 2.11; FR1, FR3, FR12): every N minutes
 * on the scheduler it locks the mailbox cursor, asks the MailboxSource for mail newer than it, runs
 * each mail through processInboundMail and writes the new cursor, all in the run's one transaction.
 * A crash, a retry or a second instance therefore never advances the cursor past an unprocessed
 * mail or leaves a lead without its cursor update.
 *
 * An error inside processInboundMail rolls back to that mail's savepoint. Before the last attempt
 * the run fails and is retried; on the last attempt the mail is skipped and logged once, so one
 * poison mail cannot stop lead capture for good. An error from the source always fails the run.
 * The log holds ids, codes and counts only, never an address, a subject or a text.
 */
import { SYSTEM_ACTORS } from '../audit/audit-writer.js';
import type { JobDefinition } from '../jobs/job-definition.js';
import { insertCursor, readCursorForUpdate, writeCursor } from './cursor-store.js';
import type { LeadClassifier } from './lead-classifier.js';
import { MailboxMismatchError, type MailboxSource } from './mailbox-source.js';
import { processInboundMail } from './process-mail.js';
export const GMAIL_LEAD_POLL_JOB = 'gmail-lead-poll';
export const GMAIL_LEAD_POLL_MAX_ATTEMPTS = 3;
/** One run stops polling after this many pages or this many milliseconds and resumes next run. */
const MAX_PAGES = 5;
const RUN_BUDGET_MS = 75_000;
const RUN_TIMEOUT_MS = 90_000;
export interface GmailLeadPollDeps {
  source: MailboxSource;
  classifier: LeadClassifier;
  /** The configured mailbox address (lower case). */
  mailbox: string;
  intervalMinutes: number;
  /** Messages for each page. */
  maxMessages: number;
  /** Gets ids, codes and counts only. */
  log?: (line: string) => void;
}
/** A short code for an error: a database error code, else the error's class name. Never its text. */
function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === 'string') return code;
  return error instanceof Error ? error.name : 'unknown';
}
export function gmailLeadPollJob(deps: GmailLeadPollDeps): JobDefinition {
  const log = deps.log ?? console.log;
  return {
    name: GMAIL_LEAD_POLL_JOB,
    label: SYSTEM_ACTORS.emailIntake,
    schedule: { kind: 'every', minutes: deps.intervalMinutes },
    maxAttempts: GMAIL_LEAD_POLL_MAX_ATTEMPTS,
    async handler(tx, ctx) {
      const signal = AbortSignal.timeout(RUN_TIMEOUT_MS);
      const address = (await deps.source.mailboxAddress(signal)).trim().toLowerCase();
      if (address !== deps.mailbox.trim().toLowerCase()) throw new MailboxMismatchError();
      const stored = await readCursorForUpdate(tx, ctx.shop, address);
      if (stored === null) {
        await insertCursor(tx, ctx.shop, address, await deps.source.startCursor(signal), ctx.now);
        log(`[gmail] run ${ctx.runCode} started a cursor; no mail read`);
        return;
      }
      const started = Date.now();
      let cursor = stored.cursor;
      const counts = { fetched: 0, leads: 0, followUps: 0, duplicates: 0, skipped: 0 };
      const ignored: Record<string, number> = {};
      for (let page = 0; page < MAX_PAGES; page++) {
        const { mails, nextCursor, more } = await deps.source.poll(cursor, { limit: deps.maxMessages, syncedAt: stored.syncedAt, signal });
        for (const mail of mails) {
          counts.fetched++;
          await tx.client.query('savepoint gmail_mail');
          try {
            const result = await processInboundMail(tx, ctx.shop, ctx.now, mail, { classifier: deps.classifier, mailbox: address });
            await tx.client.query('release savepoint gmail_mail');
            if (result.outcome === 'lead_created') counts.leads++;
            else if (result.outcome === 'follow_up_added') counts.followUps++;
            else if (result.outcome === 'duplicate') counts.duplicates++;
            else ignored[result.reason] = (ignored[result.reason] ?? 0) + 1;
          } catch (error) {
            await tx.client.query('rollback to savepoint gmail_mail');
            // A database or logic error is retried with the whole run; on the last attempt the mail is skipped.
            if (ctx.attempt < GMAIL_LEAD_POLL_MAX_ATTEMPTS) throw error;
            counts.skipped++;
            log(`[gmail] message ${mail.messageId} skipped after ${GMAIL_LEAD_POLL_MAX_ATTEMPTS} attempts: ${errorCode(error)}`);
          }
        }
        cursor = nextCursor;
        if (!more || Date.now() - started >= RUN_BUDGET_MS) break;
      }
      await writeCursor(tx, ctx.shop, address, cursor, ctx.now);
      const ignoredText = Object.entries(ignored)
        .map(([reason, n]) => `${reason}=${n}`)
        .join(' ');
      log(
        `[gmail] run ${ctx.runCode}: fetched ${counts.fetched}, leads ${counts.leads}, follow-ups ${counts.followUps}, duplicates ${counts.duplicates}, skipped ${counts.skipped}, ignored ${ignoredText === '' ? '0' : ignoredText}`,
      );
    },
  };
}
