import { describe, expect, it } from 'vitest';
import { gmailMessageToMail } from '../../src/gmail-intake/gmail-message.js';

const b64 = (text: string): string => Buffer.from(text, 'utf8').toString('base64url');
type Header = { name: string; value: string };
const headers = (...pairs: [string, string][]): Header[] => pairs.map(([name, value]) => ({ name, value }));
const baseHeaders = headers(
  ['From', 'Ramesh Kumar <Ramesh.Customer@Example.test>'],
  ['Subject', ' Bangles order '],
  ['Message-ID', '<abc.123@mail.example.test>'],
);
/** A Gmail message resource; `payload` replaces the default plain-text payload. */
const resource = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'm-1',
  threadId: 't-1',
  labelIds: ['inbox', 'UNREAD'],
  internalDate: '1796119200000',
  payload: { mimeType: 'text/plain', headers: baseHeaders, body: { data: b64('I want to order 2 bangles.') } },
  ...over,
});

describe('gmailMessageToMail', () => {
  it('reads a plain message: ids, sender, subject, text, time, labels', () => {
    const mail = gmailMessageToMail(resource());
    expect(mail).toEqual({
      messageId: 'm-1',
      threadId: 't-1',
      rfcMessageId: 'abc.123@mail.example.test',
      from: { address: 'ramesh.customer@example.test', name: 'Ramesh Kumar' },
      subject: 'Bangles order',
      text: 'I want to order 2 bangles.',
      receivedAt: new Date(1796119200000),
      labels: ['INBOX', 'UNREAD'],
      headers: {},
      attachmentCount: 0,
    });
  });

  it('prefers text/plain in multipart/alternative and ignores the HTML copy', () => {
    const mail = gmailMessageToMail(
      resource({
        payload: {
          mimeType: 'multipart/alternative',
          headers: baseHeaders,
          parts: [
            { mimeType: 'text/plain', body: { data: b64('Plain version') } },
            { mimeType: 'text/html', body: { data: b64('<p>Html <b>version</b></p>') } },
          ],
        },
      }),
    );
    expect(mail?.text).toBe('Plain version');
  });

  it('flattens an HTML-only message to text', () => {
    const mail = gmailMessageToMail(
      resource({
        payload: {
          mimeType: 'multipart/alternative',
          headers: baseHeaders,
          parts: [{ mimeType: 'text/html', body: { data: b64('<style>p{}</style><p>Need a <b>ring</b> &amp; chain</p>') } }],
        },
      }),
    );
    expect(mail?.text).toBe('Need a ring & chain');
  });

  it('decodes base64url UTF-8 text and a non-ASCII sender name', () => {
    const mail = gmailMessageToMail(
      resource({
        payload: {
          mimeType: 'text/plain',
          headers: headers(['From', `=?UTF-8?B?${Buffer.from('சத்யா').toString('base64')}?= <sathya@example.test>`], ['Subject', 'வளையல் order']),
          body: { data: b64('வணக்கம், ₹5,000 ring ✨') },
        },
      }),
    );
    expect(mail?.text).toBe('வணக்கம், ₹5,000 ring ✨');
    expect(mail?.subject).toBe('வளையல் order');
    expect(mail?.from.name).toBe('சத்யா');
    expect(mail?.from.address).toBe('sathya@example.test');
  });

  it('counts only parts that carry a file name, and does not read their data as text', () => {
    const mail = gmailMessageToMail(
      resource({
        payload: {
          mimeType: 'multipart/mixed',
          headers: baseHeaders,
          parts: [
            { mimeType: 'text/plain', body: { data: b64('See the photos') } },
            { mimeType: 'image/jpeg', filename: 'design.jpg', body: { data: b64('not text') } },
            { mimeType: 'text/plain', filename: 'notes.txt', body: { data: b64('attached notes') } },
          ],
        },
      }),
    );
    expect(mail?.attachmentCount).toBe(2);
    expect(mail?.text).toBe('See the photos');
  });

  it('gives a null address when From is missing or not an address, and a null subject for an empty one', () => {
    const none = gmailMessageToMail(resource({ payload: { mimeType: 'text/plain', headers: [], body: { data: b64('hi') } } }));
    expect(none?.from).toEqual({ address: null, name: null });
    expect(none?.subject).toBeNull();
    expect(none?.rfcMessageId).toBeNull();
    const odd = gmailMessageToMail(resource({ payload: { mimeType: 'text/plain', headers: headers(['From', 'just a name']), body: {} } }));
    expect(odd?.from.address).toBeNull();
    expect(odd?.text).toBeNull();
  });

  it('matches header names ignoring case and keeps only the headers the gates read', () => {
    const mail = gmailMessageToMail(
      resource({
        payload: {
          mimeType: 'text/plain',
          headers: headers(
            ['FROM', 'a@example.test'],
            ['SUBJECT', 'Hello'],
            ['LIST-UNSUBSCRIBE', '<mailto:x@example.test>'],
            ['Auto-Submitted', 'auto-replied'],
            ['Precedence', 'bulk'],
            ['X-Secret-Header', 'kept out'],
          ),
          body: { data: b64('x') },
        },
      }),
    );
    expect(mail?.from.address).toBe('a@example.test');
    expect(mail?.subject).toBe('Hello');
    expect(mail?.headers).toEqual({
      'list-unsubscribe': '<mailto:x@example.test>',
      'auto-submitted': 'auto-replied',
      precedence: 'bulk',
    });
  });

  it('keeps the mail when the payload is malformed, with no text', () => {
    const mail = gmailMessageToMail(resource({ payload: { parts: 'broken' } }));
    expect(mail).not.toBeNull();
    expect(mail?.text).toBeNull();
    expect(mail?.labels).toEqual(['INBOX', 'UNREAD']);
  });

  it.each([
    ['an id with a slash', resource({ id: 'a/b' })],
    ['an empty thread id', resource({ threadId: '' })],
    ['an id that is too long', resource({ id: 'x'.repeat(129) })],
    ['a missing internal date', resource({ internalDate: undefined })],
    ['a non-numeric internal date', resource({ internalDate: 'yesterday' })],
    ['a non-object', 'text'],
    ['null', null],
  ])('skips a message with %s', (_name, input) => {
    expect(gmailMessageToMail(input)).toBeNull();
  });
});
