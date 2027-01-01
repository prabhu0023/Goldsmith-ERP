import { describe, expect, it } from 'vitest';
import { gmailMailboxSource } from '../../src/gmail-intake/gmail-source.js';
import { MailboxAuthError, MailboxMismatchError, MailboxTransientError } from '../../src/gmail-intake/mailbox-source.js';

// Distinctive fake values: an error or a log line that held any of them would fail the checks below.
const CLIENT_ID = 'fake-client-id-m5.apps.example';
const CLIENT_SECRET = 'fake-client-secret-x3';
const REFRESH_TOKEN = 'fake-refresh-token-k9';
const ACCESS_TOKEN = 'fake-access-token-r2';
const BODY_TEXT = 'private-body-text-z8';
const MAILBOX = 'shop@example.test';
const SYNCED_AT = new Date('2026-12-01T10:00:00.000Z');

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const tokenOk = (expiresIn = 3600): Response => json(200, { access_token: ACCESS_TOKEN, expires_in: expiresIn, token_type: 'Bearer' });
const b64 = (text: string): string => Buffer.from(text, 'utf8').toString('base64url');
const message = (id: string, internalDate: number, threadId = `t-${id}`): Record<string, unknown> => ({
  id,
  threadId,
  labelIds: ['INBOX'],
  internalDate: String(internalDate),
  payload: {
    mimeType: 'text/plain',
    headers: [
      { name: 'From', value: 'Ramesh <ramesh@example.test>' },
      { name: 'Subject', value: 'Bangles order' },
    ],
    body: { data: b64(BODY_TEXT) },
  },
});
/** A history record that added these message ids. */
const record = (id: string, ...messageIds: string[]): Record<string, unknown> => ({
  id,
  messagesAdded: messageIds.map((m) => ({ message: { id: m, threadId: `t-${m}` } })),
});

interface Call {
  method: string;
  url: URL;
  authorization: string | null;
  body: string | null;
}
type Handler = (call: Call, signal: AbortSignal | undefined) => Response | Promise<Response>;

/** A fake fetch over a handler; `calls` lists every request made. */
function setup(handler: Handler, start = 1_000_000_000) {
  const calls: Call[] = [];
  const clock = { now: start };
  const logs: string[] = [];
  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const call: Call = {
      method: init?.method ?? 'GET',
      url: new URL(String(input)),
      authorization: new Headers(init?.headers).get('authorization'),
      body: typeof init?.body === 'string' ? init.body : null,
    };
    calls.push(call);
    return handler(call, init?.signal ?? undefined);
  }) as typeof fetch;
  const source = gmailMailboxSource({
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    refreshToken: REFRESH_TOKEN,
    expectedAddress: MAILBOX,
    fetch: fakeFetch,
    now: () => clock.now,
    log: (line) => logs.push(line),
  });
  const gmailCalls = () => calls.filter((c) => c.url.hostname === 'gmail.googleapis.com');
  const tokenCalls = () => calls.filter((c) => c.url.hostname === 'oauth2.googleapis.com');
  return { source, calls, clock, logs, gmailCalls, tokenCalls };
}

/** Routes by path: the token endpoint, profile, history, messages and a message by id. */
function route(routes: {
  profile?: () => Response;
  history?: (call: Call) => Response;
  list?: (call: Call) => Response;
  messages?: Record<string, Response | (() => Response)>;
  token?: () => Response;
}): Handler {
  return (call) => {
    const path = call.url.pathname.replace('/gmail/v1/users/me/', '');
    if (call.url.hostname === 'oauth2.googleapis.com') return (routes.token ?? tokenOk)();
    if (path === 'profile') return (routes.profile ?? (() => json(200, { emailAddress: 'Shop@Example.test', historyId: '500' })))();
    if (path === 'history') return (routes.history ?? (() => json(200, { historyId: '600' })))(call);
    if (path === 'messages') return (routes.list ?? (() => json(200, {})))(call);
    const found = routes.messages?.[path.replace('messages/', '')];
    if (found === undefined) return json(404, { error: { code: 404, message: 'Requested entity was not found.' } });
    return typeof found === 'function' ? found() : found.clone();
  };
}

const signal = () => new AbortController().signal;
const poll = (source: ReturnType<typeof setup>['source'], cursor = '100', limit = 50) =>
  source.poll(cursor, { limit, syncedAt: SYNCED_AT, signal: signal() });
const messageText = (error: unknown): string => (error as Error).message;

function expectNoSecrets(text: string): void {
  for (const value of [CLIENT_ID, CLIENT_SECRET, REFRESH_TOKEN, ACCESS_TOKEN, BODY_TEXT]) expect(text).not.toContain(value);
}

describe('gmailMailboxSource: token', () => {
  it('trades the refresh token for an access token and sends it as a bearer token', async () => {
    const t = setup(route({}));
    await t.source.startCursor(signal());
    expect(t.tokenCalls()).toHaveLength(1);
    const [token] = t.tokenCalls();
    expect(token.method).toBe('POST');
    expect(token.url.href).toBe('https://oauth2.googleapis.com/token');
    const form = new URLSearchParams(token.body ?? '');
    expect(form.get('grant_type')).toBe('refresh_token');
    expect(form.get('client_id')).toBe(CLIENT_ID);
    expect(form.get('client_secret')).toBe(CLIENT_SECRET);
    expect(form.get('refresh_token')).toBe(REFRESH_TOKEN);
    expect(t.gmailCalls()[0].authorization).toBe(`Bearer ${ACCESS_TOKEN}`);
  });

  it('caches the access token until 60 seconds before it expires, then refreshes', async () => {
    const t = setup(route({ token: () => tokenOk(3600) }));
    await t.source.startCursor(signal());
    t.clock.now += 3_539_000; // 3539 s: 61 s left
    await t.source.startCursor(signal());
    expect(t.tokenCalls()).toHaveLength(1);
    t.clock.now += 2_000; // 3541 s: 59 s left, inside the margin
    await t.source.startCursor(signal());
    expect(t.tokenCalls()).toHaveLength(2);
  });

  it.each(['invalid_grant', 'invalid_client', 'unauthorized_client'])('%s gives a MailboxAuthError that names the code and no secret', async (code) => {
    const t = setup(route({ token: () => json(400, { error: code, error_description: `Bad ${REFRESH_TOKEN} for ${CLIENT_SECRET}` }) }));
    const error = await t.source.startCursor(signal()).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(MailboxAuthError);
    expect(messageText(error)).toContain(code);
    expectNoSecrets(messageText(error));
    expect(t.gmailCalls()).toHaveLength(0);
  });

  it('a 401 without an error code gives a MailboxAuthError with the status', async () => {
    const t = setup(route({ token: () => new Response('nope', { status: 401 }) }));
    await expect(t.source.startCursor(signal())).rejects.toThrow(/HTTP 401/);
  });

  it.each([500, 503, 429])('a token service answering %s gives a MailboxTransientError', async (status) => {
    const t = setup(route({ token: () => json(status, { error: 'backend_error' }) }));
    await expect(t.source.startCursor(signal())).rejects.toBeInstanceOf(MailboxTransientError);
  });

  it('a malformed token response is transient', async () => {
    const t = setup(route({ token: () => json(200, { access_token: '' }) }));
    await expect(t.source.startCursor(signal())).rejects.toBeInstanceOf(MailboxTransientError);
  });
});

describe('gmailMailboxSource: failures', () => {
  it.each([500, 502, 503, 429])('Gmail answering %s is transient and the error holds no body', async (status) => {
    const t = setup(route({ profile: () => json(status, { error: { message: BODY_TEXT } }) }));
    const error = await t.source.startCursor(signal()).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(MailboxTransientError);
    expect(messageText(error)).toContain(String(status));
    expectNoSecrets(messageText(error));
  });

  it('a network error is transient and the error holds no cause text', async () => {
    const t = setup(() => {
      throw new TypeError(`fetch failed for ${CLIENT_SECRET}`);
    });
    const error = await t.source.startCursor(signal()).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(MailboxTransientError);
    expectNoSecrets(messageText(error));
  });

  it('a request that is aborted (the run or the 15 s timeout) is transient', async () => {
    const controller = new AbortController();
    const t = setup(
      (_call, requestSignal) =>
        new Promise<Response>((_resolve, reject) => {
          requestSignal?.addEventListener('abort', () => reject(requestSignal.reason));
        }),
    );
    const pending = t.source.startCursor(controller.signal);
    controller.abort(new DOMException('The operation timed out', 'TimeoutError'));
    await expect(pending).rejects.toBeInstanceOf(MailboxTransientError);
  });

  it('a 403 with a rate limit reason is transient; any other 403 is an auth error with the status only', async () => {
    const limited = setup(route({ profile: () => json(403, { error: { errors: [{ reason: 'userRateLimitExceeded' }] } }) }));
    await expect(limited.source.startCursor(signal())).rejects.toBeInstanceOf(MailboxTransientError);
    const denied = setup(route({ profile: () => json(403, { error: { errors: [{ reason: 'insufficientPermissions' }], message: BODY_TEXT } }) }));
    const error = await denied.source.startCursor(signal()).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(MailboxAuthError);
    expect(messageText(error)).toContain('HTTP 403');
    expectNoSecrets(messageText(error));
  });

  it('a 401 from Gmail gets one retry with a fresh token, a second 401 is an auth error', async () => {
    let profileCalls = 0;
    const retried = setup(
      route({
        profile: () => {
          profileCalls += 1;
          return profileCalls === 1 ? json(401, {}) : json(200, { emailAddress: MAILBOX, historyId: '500' });
        },
      }),
    );
    await expect(retried.source.startCursor(signal())).resolves.toBe('500');
    expect(retried.tokenCalls()).toHaveLength(2);
    const refused = setup(route({ profile: () => json(401, {}) }));
    await expect(refused.source.startCursor(signal())).rejects.toBeInstanceOf(MailboxAuthError);
    expect(refused.gmailCalls()).toHaveLength(2);
  });

  it('an unexpected profile or history shape is transient', async () => {
    await expect(setup(route({ profile: () => json(200, { emailAddress: 5 }) })).source.startCursor(signal())).rejects.toThrow(
      MailboxTransientError,
    );
    const t = setup(route({ history: () => json(200, { history: 'broken' }) }));
    await expect(poll(t.source)).rejects.toThrow(MailboxTransientError);
    const html = setup(route({ history: () => new Response('<html>error</html>', { status: 200 }) }));
    await expect(poll(html.source)).rejects.toThrow('unexpected response');
  });
});

describe('gmailMailboxSource: profile', () => {
  it('returns the account address in lower case and the history id as the start cursor', async () => {
    const t = setup(route({}));
    await expect(t.source.mailboxAddress(signal())).resolves.toBe(MAILBOX);
    await expect(t.source.startCursor(signal())).resolves.toBe('500');
    expect(t.gmailCalls().map((c) => c.url.pathname)).toEqual(['/gmail/v1/users/me/profile', '/gmail/v1/users/me/profile']);
  });

  it('refuses an account other than the configured mailbox, naming neither address', async () => {
    const t = setup(route({ profile: () => json(200, { emailAddress: 'someone.else@example.test', historyId: '1' }) }));
    const error = await t.source.mailboxAddress(signal()).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(MailboxMismatchError);
    expect(messageText(error)).not.toContain('example.test');
  });
});

describe('gmailMailboxSource: history', () => {
  it('reads new inbox mail from the cursor, oldest first, and moves the cursor to the mailbox history id', async () => {
    const t = setup(
      route({
        history: () => json(200, { history: [record('101', 'a'), record('102', 'b')], historyId: '650' }),
        messages: { a: json(200, message('a', 2000)), b: json(200, message('b', 3000)) },
      }),
    );
    const page = await poll(t.source);
    expect(page.mails.map((m) => m.messageId)).toEqual(['a', 'b']);
    expect(page.mails[0]).toMatchObject({ threadId: 't-a', subject: 'Bangles order', text: BODY_TEXT });
    expect(page).toMatchObject({ nextCursor: '650', more: false });
    const history = t.gmailCalls().find((c) => c.url.pathname.endsWith('/history'));
    expect(Object.fromEntries(history?.url.searchParams ?? [])).toEqual({
      startHistoryId: '100',
      historyTypes: 'messageAdded',
      labelId: 'INBOX',
      maxResults: '100',
    });
    expect(t.gmailCalls().filter((c) => c.url.pathname.includes('/messages/')).every((c) => c.url.searchParams.get('format') === 'full')).toBe(
      true,
    );
  });

  it('an empty history returns no mail and the mailbox history id', async () => {
    const t = setup(route({ history: () => json(200, { historyId: '700' }) }));
    await expect(poll(t.source)).resolves.toEqual({ mails: [], nextCursor: '700', more: false });
  });

  it('follows nextPageToken and reads each message once', async () => {
    const pages: string[] = [];
    const t = setup(
      route({
        history: (call) => {
          const token = call.url.searchParams.get('pageToken');
          pages.push(token ?? 'first');
          return token === null
            ? json(200, { history: [record('101', 'a'), record('102', 'b')], nextPageToken: 'p2', historyId: '650' })
            : json(200, { history: [record('103', 'b', 'c')], historyId: '650' });
        },
        messages: { a: json(200, message('a', 1)), b: json(200, message('b', 2)), c: json(200, message('c', 3)) },
      }),
    );
    const page = await poll(t.source);
    expect(pages).toEqual(['first', 'p2']);
    expect(page.mails.map((m) => m.messageId)).toEqual(['a', 'b', 'c']);
    expect(page.nextCursor).toBe('650');
  });

  it('stops at a record boundary when the limit is reached, and continues from that record', async () => {
    const t = setup(
      route({
        history: () => json(200, { history: [record('101', 'a'), record('102', 'b'), record('103', 'c')], historyId: '650' }),
        messages: { a: json(200, message('a', 1)), b: json(200, message('b', 2)), c: json(200, message('c', 3)) },
      }),
    );
    const page = await poll(t.source, '100', 2);
    expect(page.mails.map((m) => m.messageId)).toEqual(['a', 'b']);
    expect(page).toMatchObject({ nextCursor: '102', more: true });
  });

  it('does not split a record: one that would pass the limit waits for the next page', async () => {
    const t = setup(
      route({
        history: () => json(200, { history: [record('101', 'a'), record('102', 'b', 'c')], historyId: '650' }),
        messages: { a: json(200, message('a', 1)), b: json(200, message('b', 2)), c: json(200, message('c', 3)) },
      }),
    );
    const page = await poll(t.source, '100', 2);
    expect(page.mails.map((m) => m.messageId)).toEqual(['a']);
    expect(page).toMatchObject({ nextCursor: '101', more: true });
    // A first record larger than the limit is taken whole so the cursor can move.
    const big = setup(
      route({
        history: () => json(200, { history: [record('101', 'b', 'c')], historyId: '650' }),
        messages: { b: json(200, message('b', 2)), c: json(200, message('c', 3)) },
      }),
    );
    const bigPage = await poll(big.source, '100', 1);
    expect(bigPage.mails).toHaveLength(2);
    expect(bigPage).toMatchObject({ nextCursor: '101', more: true });
  });

  it('skips a message deleted since (404) and one with an invalid shape, without failing', async () => {
    const t = setup(
      route({
        history: () => json(200, { history: [record('101', 'a', 'gone', 'bad'), record('102', 'c')], historyId: '650' }),
        messages: { a: json(200, message('a', 1)), bad: json(200, { id: 'bad' }), c: json(200, message('c', 3)) },
      }),
    );
    const page = await poll(t.source);
    expect(page.mails.map((m) => m.messageId)).toEqual(['a', 'c']);
    expect(t.logs).toEqual(['[gmail] skipped 2 message(s) that were deleted or unreadable']);
  });

  it('never requests a message id that is not a Gmail id', async () => {
    const t = setup(
      route({
        history: () => json(200, { history: [record('101', '../profile', 'a')], historyId: '650' }),
        messages: { a: json(200, message('a', 1)) },
      }),
    );
    const page = await poll(t.source);
    expect(page.mails.map((m) => m.messageId)).toEqual(['a']);
    expect(t.gmailCalls().map((c) => c.url.pathname)).not.toContain('/gmail/v1/users/me/messages/../profile');
    expect(t.gmailCalls().filter((c) => c.url.pathname.includes('profile'))).toHaveLength(0);
  });
});

describe('gmailMailboxSource: expired cursor', () => {
  it('lists the inbox of the last sync window, oldest first, and resets the cursor to the profile history id', async () => {
    let listParams: Record<string, string> = {};
    const t = setup(
      route({
        history: () => json(404, { error: { code: 404 } }),
        profile: () => json(200, { emailAddress: MAILBOX, historyId: '900' }),
        // messages.list returns the newest first
        list: (call) => {
          listParams = Object.fromEntries(call.url.searchParams);
          return json(200, { messages: [{ id: 'c' }, { id: 'b' }, { id: 'a' }] });
        },
        messages: { a: json(200, message('a', 1000)), b: json(200, message('b', 2000)), c: json(200, message('c', 3000)) },
      }),
    );
    const page = await poll(t.source, '100', 50);
    expect(page.mails.map((m) => m.messageId)).toEqual(['a', 'b', 'c']);
    expect(page).toMatchObject({ nextCursor: '900', more: false });
    const after = Math.floor((SYNCED_AT.getTime() - 3_600_000) / 1000);
    expect(listParams).toEqual({ q: `in:inbox after:${after}`, maxResults: '50' });
    expect(t.logs.filter((line) => line === '[gmail] resync')).toHaveLength(1);
    // The profile is read before the list, so mail that arrives during the resync is read next run.
    const paths = t.gmailCalls().map((c) => c.url.pathname.replace('/gmail/v1/users/me/', ''));
    expect(paths.indexOf('profile')).toBeLessThan(paths.indexOf('messages'));
  });

  it('reads at most the limit across pages of the list', async () => {
    const t = setup(
      route({
        history: () => json(404, {}),
        list: (call) =>
          call.url.searchParams.get('pageToken') === null
            ? json(200, { messages: [{ id: 'c' }, { id: 'b' }], nextPageToken: 'p2' })
            : json(200, { messages: [{ id: 'a' }] }),
        messages: { a: json(200, message('a', 1)), b: json(200, message('b', 2)), c: json(200, message('c', 3)) },
      }),
    );
    const page = await poll(t.source, '100', 3);
    expect(page.mails).toHaveLength(3);
    const limited = setup(
      route({
        history: () => json(404, {}),
        list: () => json(200, { messages: [{ id: 'c' }, { id: 'b' }], nextPageToken: 'p2' }),
        messages: { b: json(200, message('b', 2)), c: json(200, message('c', 3)) },
      }),
    );
    expect((await poll(limited.source, '100', 2)).mails.map((m) => m.messageId)).toEqual(['b', 'c']);
    expect(limited.gmailCalls().filter((c) => c.url.pathname.endsWith('/messages'))).toHaveLength(1);
  });
});

describe('gmailMailboxSource: what it sends', () => {
  it('sends only GET requests to gmail.googleapis.com, and only the token POST to Google sign-in', async () => {
    const t = setup(
      route({
        history: (call) =>
          call.url.searchParams.get('startHistoryId') === 'expired'
            ? json(404, {})
            : json(200, { history: [record('101', 'a')], historyId: '650' }),
        list: () => json(200, { messages: [{ id: 'a' }] }),
        messages: { a: json(200, message('a', 1)) },
      }),
    );
    await t.source.mailboxAddress(signal());
    await t.source.startCursor(signal());
    await poll(t.source, '100');
    await poll(t.source, 'expired');
    expect(t.gmailCalls().length).toBeGreaterThan(5);
    expect(t.gmailCalls().every((c) => c.method === 'GET')).toBe(true);
    expect(t.gmailCalls().every((c) => c.url.pathname.startsWith('/gmail/v1/users/me/'))).toBe(true);
    expect(t.calls.filter((c) => c.method !== 'GET').every((c) => c.method === 'POST' && c.url.hostname === 'oauth2.googleapis.com')).toBe(true);
    expect(t.calls.every((c) => c.url.protocol === 'https:')).toBe(true);
    expect(t.calls.every((c) => ['gmail.googleapis.com', 'oauth2.googleapis.com'].includes(c.url.hostname))).toBe(true);
  });

  it('puts no token, secret or body into the logs of a full run', async () => {
    const t = setup(
      route({
        history: () => json(200, { history: [record('101', 'a', 'gone')], historyId: '650' }),
        messages: { a: json(200, message('a', 1)) },
      }),
    );
    await poll(t.source);
    for (const line of t.logs) expectNoSecrets(line);
  });
});
