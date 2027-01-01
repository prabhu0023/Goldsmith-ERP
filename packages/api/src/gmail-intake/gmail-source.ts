/**
 * The Gmail implementation of `MailboxSource` (Gmail lead automation, design 2.5 and 2.15; NFR1,
 * NFR3). Plain `fetch`, scope `gmail.readonly`, and only GET requests to gmail.googleapis.com
 * (profile, history, messages); the one POST goes to Google's token endpoint to trade the refresh
 * token for an access token, which is cached until 60 seconds before it expires.
 *
 * Errors are fixed sentences plus an HTTP status or a Google error code. They never hold a URL
 * query, a response body, a header or a token. Every request times out after 15 seconds.
 */
import { z } from 'zod';
import { GMAIL_ID, gmailMessageToMail } from './gmail-message.js';
import {
  type InboundMail,
  MailboxAuthError,
  MailboxMismatchError,
  type MailboxPage,
  type MailboxSource,
  MailboxTransientError,
} from './mailbox-source.js';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me/';
const REQUEST_TIMEOUT_MS = 15_000;
/** The access token is treated as expired this long before Google says so. */
const TOKEN_MARGIN_MS = 60_000;
const HISTORY_PAGE_SIZE = '100';
/** A resync lists the mail of the last sync window, starting this long before it. */
const RESYNC_MARGIN_MS = 3_600_000;
const RATE_LIMIT_REASONS = new Set(['rateLimitExceeded', 'userRateLimitExceeded']);
/** A Google error code is short and made of lower-case letters and underscores. */
const ERROR_CODE = /^[a-z_]{1,40}$/;

export interface GmailSourceOptions {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  /** The configured mailbox. When set, `mailboxAddress` refuses a token of another account. */
  expectedAddress?: string;
  fetch?: typeof fetch;
  /** Milliseconds since the epoch; a test passes a manual clock. */
  now?: () => number;
  /** Gets codes and counts only. */
  log?: (line: string) => void;
}

const tokenSchema = z.object({ access_token: z.string().min(1), expires_in: z.number().positive() });
const profileSchema = z.object({ emailAddress: z.string().min(1), historyId: z.string().min(1) });
const historySchema = z.object({
  history: z
    .array(
      z.object({
        id: z.string().min(1),
        messagesAdded: z.array(z.object({ message: z.object({ id: z.string() }) })).optional(),
      }),
    )
    .optional(),
  nextPageToken: z.string().min(1).optional(),
  historyId: z.string().min(1).optional(),
});
const listSchema = z.object({
  messages: z.array(z.object({ id: z.string() })).optional(),
  nextPageToken: z.string().min(1).optional(),
});

/** What `get` returns for a 404, apart from any JSON body. */
const NOT_FOUND = Symbol('not found');
const unexpected = (): MailboxTransientError => new MailboxTransientError('Gmail sent an unexpected response');
const codeOf = (body: unknown): string | null => {
  const code = (body as { error?: unknown } | null)?.error;
  return typeof code === 'string' && ERROR_CODE.test(code) ? code : null;
};
const reasonOf = (body: unknown): string | null => {
  const reason = (body as { error?: { errors?: { reason?: unknown }[] } } | null)?.error?.errors?.[0]?.reason;
  return typeof reason === 'string' && /^[A-Za-z]{1,40}$/.test(reason) ? reason : null;
};

export function gmailMailboxSource(options: GmailSourceOptions): MailboxSource {
  const doFetch = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const log = options.log ?? console.log;
  let cached: { token: string; expiresAt: number } | null = null;

  /** One request with the 15-second timeout. A network failure or a timeout is transient. */
  async function send(url: string, init: RequestInit, signal: AbortSignal): Promise<{ status: number; body: unknown }> {
    try {
      const response = await doFetch(url, { ...init, signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]) });
      const text = await response.text();
      let body: unknown;
      try {
        body = text === '' ? undefined : JSON.parse(text);
      } catch {
        body = undefined;
      }
      return { status: response.status, body };
    } catch {
      throw new MailboxTransientError('Could not reach Google (network error or timeout)');
    }
  }

  async function accessToken(signal: AbortSignal): Promise<string> {
    if (cached && now() < cached.expiresAt - TOKEN_MARGIN_MS) return cached.token;
    cached = null;
    const form = new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: options.clientId,
      client_secret: options.clientSecret,
      refresh_token: options.refreshToken,
    });
    const { status, body } = await send(
      TOKEN_URL,
      { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form.toString() },
      signal,
    );
    if (status === 429 || status >= 500) throw new MailboxTransientError(`Google's token service failed (HTTP ${status})`);
    if (status !== 200) {
      throw new MailboxAuthError(`Google refused the Gmail credentials (${codeOf(body) ?? `HTTP ${status}`})`);
    }
    const parsed = tokenSchema.safeParse(body);
    if (!parsed.success) throw new MailboxTransientError('Google sent an unexpected token response');
    cached = { token: parsed.data.access_token, expiresAt: now() + parsed.data.expires_in * 1000 };
    return cached.token;
  }

  /** GET on the Gmail API: the JSON body, or NOT_FOUND when Gmail answers 404. */
  async function get(path: string, params: Record<string, string>, signal: AbortSignal): Promise<unknown> {
    const url = `${API_BASE}${path}?${new URLSearchParams(params).toString()}`;
    for (let attempt = 0; ; attempt += 1) {
      const token = await accessToken(signal);
      const { status, body } = await send(url, { method: 'GET', headers: { Authorization: `Bearer ${token}` } }, signal);
      if (status === 401 && attempt === 0) {
        // The access token may have been revoked early; one retry with a fresh one.
        cached = null;
        continue;
      }
      if (status === 404) return NOT_FOUND;
      if (status === 200) return body;
      if (status === 429 || status >= 500) throw new MailboxTransientError(`Gmail failed (HTTP ${status})`);
      const reason = reasonOf(body);
      if (status === 403 && reason !== null && RATE_LIMIT_REASONS.has(reason)) {
        throw new MailboxTransientError(`Gmail rate limit (HTTP 403, ${reason})`);
      }
      throw new MailboxAuthError(`Gmail refused the request (HTTP ${status})`);
    }
  }

  async function profile(signal: AbortSignal): Promise<z.infer<typeof profileSchema>> {
    const parsed = profileSchema.safeParse(await get('profile', {}, signal));
    if (!parsed.success) throw unexpected();
    return parsed.data;
  }

  /** The mails for these ids, in the given order; a message deleted since (404) or unusable is skipped. */
  async function fetchMails(ids: string[], signal: AbortSignal): Promise<InboundMail[]> {
    const mails: InboundMail[] = [];
    let skipped = 0;
    for (const id of ids) {
      if (!GMAIL_ID.test(id)) {
        skipped += 1;
        continue;
      }
      const resource = await get(`messages/${encodeURIComponent(id)}`, { format: 'full' }, signal);
      const mail = resource === NOT_FOUND ? null : gmailMessageToMail(resource);
      if (mail === null) skipped += 1;
      else mails.push(mail);
    }
    if (skipped > 0) log(`[gmail] skipped ${skipped} message(s) that were deleted or unreadable`);
    return mails;
  }

  /** The cursor has expired: list the inbox mail of the last sync window (design 2.5, step 5). */
  async function resync(limit: number, syncedAt: Date, signal: AbortSignal): Promise<MailboxPage> {
    log('[gmail] resync');
    const nextCursor = (await profile(signal)).historyId;
    const after = Math.floor((syncedAt.getTime() - RESYNC_MARGIN_MS) / 1000);
    const ids: string[] = [];
    let pageToken: string | undefined;
    do {
      const params: Record<string, string> = { q: `in:inbox after:${after}`, maxResults: String(limit) };
      if (pageToken !== undefined) params.pageToken = pageToken;
      const parsed = listSchema.safeParse(await get('messages', params, signal));
      if (!parsed.success) throw unexpected();
      for (const { id } of parsed.data.messages ?? []) if (ids.length < limit) ids.push(id);
      pageToken = ids.length < limit ? parsed.data.nextPageToken : undefined;
    } while (pageToken !== undefined);
    const mails = await fetchMails(ids, signal);
    mails.sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime());
    return { mails, nextCursor, more: false };
  }

  return {
    async mailboxAddress(signal) {
      const address = (await profile(signal)).emailAddress.trim().toLowerCase();
      if (options.expectedAddress !== undefined && address !== options.expectedAddress.trim().toLowerCase()) {
        throw new MailboxMismatchError();
      }
      return address;
    },

    async startCursor(signal) {
      return (await profile(signal)).historyId;
    },

    async poll(cursor, { limit, syncedAt, signal }) {
      const ids: string[] = [];
      const seen = new Set<string>();
      let pageToken: string | undefined;
      let lastRecord = cursor;
      let stoppedAt: string | null = null;
      let listEnd = cursor;
      paging: do {
        const params: Record<string, string> = {
          startHistoryId: cursor,
          historyTypes: 'messageAdded',
          labelId: 'INBOX',
          maxResults: HISTORY_PAGE_SIZE,
        };
        if (pageToken !== undefined) params.pageToken = pageToken;
        const body = await get('history', params, signal);
        // An expired cursor: Gmail answers 404 and the inbox of the last sync window is read again.
        if (body === NOT_FOUND) return resync(limit, syncedAt, signal);
        const parsed = historySchema.safeParse(body);
        if (!parsed.success) throw unexpected();
        for (const record of parsed.data.history ?? []) {
          const added = [
            ...new Set((record.messagesAdded ?? []).map((m) => m.message.id).filter((id) => !seen.has(id))),
          ];
          // A record is never split: stop before one that would pass the limit, unless it is the first.
          if (ids.length > 0 && ids.length + added.length > limit) {
            stoppedAt = lastRecord;
            break paging;
          }
          for (const id of added) {
            seen.add(id);
            ids.push(id);
          }
          lastRecord = record.id;
          if (ids.length >= limit) {
            stoppedAt = record.id;
            break paging;
          }
        }
        listEnd = parsed.data.historyId ?? lastRecord;
        pageToken = parsed.data.nextPageToken;
      } while (pageToken !== undefined);
      const mails = await fetchMails(ids, signal);
      return stoppedAt === null ? { mails, nextCursor: listEnd, more: false } : { mails, nextCursor: stoppedAt, more: true };
    },
  };
}
