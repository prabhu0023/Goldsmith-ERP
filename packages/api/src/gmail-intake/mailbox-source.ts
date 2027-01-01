/**
 * The seam between Gmail and the lead pipeline (Gmail lead automation, design 2.4; FR2). Lead logic
 * imports only these types, never Gmail code, so a Pub/Sub push receiver or another provider can
 * implement `MailboxSource` later without a change to lead logic.
 *
 * Error messages are fixed sentences plus an HTTP status or Google error code. They never hold a
 * response body, a header, a URL query string, an address or a token (NFR1, NFR2).
 */
export interface InboundMail {
  /** The provider's id for this message (Gmail message id). */
  messageId: string;
  /** The provider's conversation id (Gmail thread id). */
  threadId: string;
  /** RFC 5322 Message-ID header without <>, or null. */
  rfcMessageId: string | null;
  from: { address: string | null; name: string | null };
  subject: string | null;
  /** Plain text: text/plain part, else HTML with tags removed. Null when neither exists. */
  text: string | null;
  receivedAt: Date;
  /** Provider labels, upper case (Gmail: INBOX, SENT, SPAM, CATEGORY_PROMOTIONS, ...). */
  labels: readonly string[];
  /** Lower-case names of the headers the gates read (auto-submitted, precedence, list-id, list-unsubscribe, x-autoreply). */
  headers: Readonly<Record<string, string>>;
  attachmentCount: number;
}
export interface MailboxPage {
  mails: InboundMail[];
  /** Opaque. Store it and pass it to the next poll. */
  nextCursor: string;
  /** True when the page stopped at the limit and more is waiting. */
  more: boolean;
}
export interface MailboxSource {
  /** The account the credentials belong to (lower case). Throws MailboxMismatchError if it is not the configured mailbox. */
  mailboxAddress(signal: AbortSignal): Promise<string>;
  /** The cursor that means "everything from now on". */
  startCursor(signal: AbortSignal): Promise<string>;
  /** Mail added after `cursor`, oldest first, at most `limit`. `syncedAt` bounds the resync when the cursor has expired. */
  poll(cursor: string, opts: { limit: number; syncedAt: Date; signal: AbortSignal }): Promise<MailboxPage>;
}
/** The provider refused or revoked the credentials. A person has to replace them. */
export class MailboxAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MailboxAuthError';
  }
}
/** The credentials belong to another account than the configured mailbox. */
export class MailboxMismatchError extends Error {
  constructor(message = 'The Gmail account does not match the configured mailbox') {
    super(message);
    this.name = 'MailboxMismatchError';
  }
}
/** A failure a later run can get past: 5xx, 429, timeout, network. */
export class MailboxTransientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MailboxTransientError';
  }
}
