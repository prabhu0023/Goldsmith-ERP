/**
 * Set-up for the Gmail lead intake tests. Nothing here talks to Google: `fakeMailboxSource` is a
 * MailboxSource over a list the test fills, and `startGmail` is a notify shop with the
 * gmail-lead-poll job, a manual clock and a scheduler that sees only that shop.
 */
import type pg from 'pg';
import { GMAIL_LEAD_POLL_JOB, gmailLeadPollJob } from '../../src/gmail-intake/gmail-lead-poll-job.js';
import { type LeadClassifier, ruleBasedClassifier } from '../../src/gmail-intake/lead-classifier.js';
import type { InboundMail, MailboxPage, MailboxSource } from '../../src/gmail-intake/mailbox-source.js';
import { makeScheduler, manualClock, runsOf } from '../jobs/job-test-helpers.js';
import { notifyConsumer, notifyShop } from '../notifications/notify-test-helpers.js';
export const MAILBOX = 'shop@example.test';
export const CUSTOMER = 'ramesh.customer@example.test';
let counter = 0;
/** An inbox mail from a customer with a keyword ("order") in its text; `over` replaces any field. */
export function aMail(over: Partial<InboundMail> = {}): InboundMail {
  counter += 1;
  return {
    messageId: `m${counter}`,
    threadId: `t${counter}`,
    rfcMessageId: `rfc-${counter}@mail.example.test`,
    from: { address: CUSTOMER, name: 'Ramesh Kumar' },
    subject: 'Bangles order',
    text: 'I want to order 2 bangles 22k.',
    receivedAt: new Date('2026-12-01T10:00:00.000Z'),
    labels: ['INBOX'],
    headers: {},
    attachmentCount: 0,
    ...over,
  };
}
export interface FakeMailboxSource extends MailboxSource {
  /** Mail that arrives after the current end; the next poll returns it. */
  deliver(...mails: InboundMail[]): void;
  /** Make `times` calls of poll throw `error`, after `after` calls that succeed. */
  failPoll(error: Error, opts?: { times?: number; after?: number }): void;
  readonly calls: { mailboxAddress: number; startCursor: number; poll: number };
  /** The cursors poll was called with. */
  readonly polledFrom: string[];
}
/** A cursor is the number of mails delivered so far; startCursor is "from now on". */
export function fakeMailboxSource(address = MAILBOX): FakeMailboxSource {
  const all: InboundMail[] = [];
  const calls = { mailboxAddress: 0, startCursor: 0, poll: 0 };
  const polledFrom: string[] = [];
  let failure: { error: Error; times: number; after: number } | null = null;
  const maybeFail = () => {
    if (failure === null) return;
    if (failure.after > 0) {
      failure.after -= 1;
      return;
    }
    if (failure.times > 0) {
      failure.times -= 1;
      throw failure.error;
    }
  };
  return {
    calls,
    polledFrom,
    deliver: (...mails) => {
      all.push(...mails);
    },
    failPoll: (error, { times = 1, after = 0 } = {}) => {
      failure = { error, times, after };
    },
    async mailboxAddress() {
      calls.mailboxAddress += 1;
      return address;
    },
    async startCursor() {
      calls.startCursor += 1;
      return String(all.length);
    },
    async poll(cursor, { limit }): Promise<MailboxPage> {
      calls.poll += 1;
      polledFrom.push(cursor);
      maybeFail();
      const from = Number(cursor);
      const mails = all.slice(from, from + limit);
      const end = from + mails.length;
      return { mails, nextCursor: String(end), more: end < all.length };
    },
  };
}
export interface StartOptions {
  at?: string;
  intervalMinutes?: number;
  maxMessages?: number;
  classifier?: LeadClassifier;
  source?: FakeMailboxSource;
}
export async function startGmail(pool: pg.Pool, name: string, opts: StartOptions = {}) {
  const shop = await notifyShop(pool, name);
  const source = opts.source ?? fakeMailboxSource();
  const clock = manualClock(opts.at ?? '2026-12-01T10:00:00.000Z');
  const lines: string[] = [];
  const job = gmailLeadPollJob({
    source,
    classifier: opts.classifier ?? ruleBasedClassifier(),
    mailbox: MAILBOX,
    intervalMinutes: opts.intervalMinutes ?? 15,
    maxMessages: opts.maxMessages ?? 50,
    log: (l) => lines.push(l),
  });
  const scheduler = makeScheduler(pool, clock, shop, [job]);
  /** Run the scheduler once at `at` (the clock is set to it). */
  const tickAt = async (at: string) => {
    clock.set(at);
    await scheduler.tick();
  };
  const runs = () => runsOf(pool, shop, GMAIL_LEAD_POLL_JOB);
  const notify = () => notifyConsumer(pool, clock, shop);
  return { shop, source, clock, lines, job, scheduler, tickAt, runs, notify };
}
/** Row counts of the tables a lead or a follow-up writes to, and of the outbox, for "nothing changed" checks. */
export async function countsOf(pool: pg.Pool, shopId: string) {
  const { rows } = await pool.query<Record<string, number>>(
    `select (select count(*) from leads where shop_id = $1)::int as leads,
            (select count(*) from inbound_messages where shop_id = $1)::int as inbound,
            (select count(*) from lead_fields where shop_id = $1)::int as fields,
            (select count(*) from audit_entries where shop_id = $1 and kind like 'lead_%')::int as audits,
            (select count(*) from outbox_events where shop_id = $1 and topic = 'lead.alert')::int as alerts,
            (select count(*) from notifications where shop_id = $1)::int as notifications`,
    [shopId],
  );
  return rows[0];
}
export async function cursorOf(pool: pg.Pool, shopId: string): Promise<{ cursor: string; synced_at: Date } | undefined> {
  const { rows } = await pool.query<{ cursor: string; synced_at: Date }>(
    `select cursor, synced_at from mailbox_cursors where shop_id = $1 and provider = 'gmail' and mailbox = $2`,
    [shopId, MAILBOX],
  );
  return rows[0];
}
