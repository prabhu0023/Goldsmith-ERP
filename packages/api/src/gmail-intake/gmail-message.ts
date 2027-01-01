/**
 * A Gmail message resource (`format=full`) as an `InboundMail` (Gmail lead automation, design 2.3,
 * 2.5 and 2.16). Pure: no network. Everything from Gmail is untrusted, so the fields used are
 * checked with zod and anything else is ignored.
 *
 * A message with an invalid id, thread id or internal date is skipped (null). A malformed payload
 * is not fatal: the mail keeps no text and no headers, and the gates and classifier still see the
 * labels and whatever did parse. The text is not truncated here and NUL characters are not removed;
 * `processInboundMail` does both. The attachment count only counts parts that carry a file name.
 */
import { addressParser } from 'postal-mime';
import { z } from 'zod';
import { htmlToText } from '../email-intake/email-intake-job.js';
import type { InboundMail } from './mailbox-source.js';

/** Gmail ids are short strings of letters, digits, `_` and `-`. */
export const GMAIL_ID = /^[A-Za-z0-9_-]{1,128}$/;
/** The headers the gates read (lower-case names); see mail-gates.ts. */
const GATE_HEADERS = ['auto-submitted', 'precedence', 'list-id', 'list-unsubscribe', 'x-autoreply'] as const;
const MAX_ADDRESS = 254;
const ADDRESS_SHAPE = /^[^\s@<>]+@[^\s@<>]+$/;
/** Parts nested deeper than this are not read. */
const MAX_DEPTH = 20;

interface Part {
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string };
  parts?: Part[];
}
const partSchema: z.ZodType<Part> = z.lazy(() =>
  z.object({
    mimeType: z.string().optional(),
    filename: z.string().optional(),
    headers: z.array(z.object({ name: z.string(), value: z.string() })).optional(),
    body: z.object({ data: z.string().optional() }).optional(),
    parts: z.array(partSchema).optional(),
  }),
);
const messageSchema = z.object({
  id: z.string().regex(GMAIL_ID),
  threadId: z.string().regex(GMAIL_ID),
  labelIds: z.array(z.string()).optional().catch(undefined),
  internalDate: z.string().regex(/^\d{1,16}$/),
  payload: partSchema.optional().catch(undefined),
});

const decode = (data: string): string => Buffer.from(data, 'base64url').toString('utf8');

/** The text/plain parts in order, else the text/html parts flattened; null when neither has text. */
function textOf(root: Part): string | null {
  const plain: string[] = [];
  const html: string[] = [];
  const walk = (part: Part, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    const type = part.mimeType?.toLowerCase() ?? '';
    const isFile = (part.filename ?? '') !== '';
    if (!isFile && part.body?.data !== undefined) {
      if (type === 'text/plain') plain.push(decode(part.body.data));
      else if (type === 'text/html') html.push(decode(part.body.data));
    }
    for (const child of part.parts ?? []) walk(child, depth + 1);
  };
  walk(root, 0);
  const nonEmpty = (pieces: string[]): string | null => {
    const text = pieces.join('\n').trim();
    return text === '' ? null : text;
  };
  return nonEmpty(plain) ?? nonEmpty(html.map(htmlToText));
}

function attachmentsOf(root: Part): number {
  let count = 0;
  const walk = (part: Part, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    if ((part.filename ?? '') !== '') count += 1;
    for (const child of part.parts ?? []) walk(child, depth + 1);
  };
  walk(root, 0);
  return count;
}

/** The first mailbox of a From header (a group's first member); the address is null unless it is well formed. */
function fromOf(value: string | undefined): InboundMail['from'] {
  if (value === undefined) return { address: null, name: null };
  const box = addressParser(value, { flatten: true })[0];
  const address = box?.address?.trim().toLowerCase() ?? '';
  const name = box?.name?.trim() ?? '';
  return {
    address: address !== '' && address.length <= MAX_ADDRESS && ADDRESS_SHAPE.test(address) ? address : null,
    name: name === '' ? null : name,
  };
}

/** The mail, or null when the message resource is not usable (counted and skipped by the caller). */
export function gmailMessageToMail(resource: unknown): InboundMail | null {
  const parsed = messageSchema.safeParse(resource);
  if (!parsed.success) return null;
  const message = parsed.data;
  const receivedAt = new Date(Number(message.internalDate));
  if (Number.isNaN(receivedAt.getTime())) return null;
  const payload = message.payload;
  // Header names are matched ignoring case; the first of a repeated header wins.
  const all = new Map<string, string>();
  for (const { name, value } of payload?.headers ?? []) {
    const key = name.toLowerCase();
    if (!all.has(key)) all.set(key, value);
  }
  const headers: Record<string, string> = {};
  for (const name of GATE_HEADERS) {
    const value = all.get(name);
    if (value !== undefined) headers[name] = value;
  }
  const subject = all.get('subject')?.trim() ?? '';
  const rfcId = (all.get('message-id') ?? '').trim().replace(/^<|>$/g, '').trim();
  return {
    messageId: message.id,
    threadId: message.threadId,
    rfcMessageId: rfcId === '' ? null : rfcId,
    from: fromOf(all.get('from')),
    subject: subject === '' ? null : subject,
    text: payload ? textOf(payload) : null,
    receivedAt,
    labels: (message.labelIds ?? []).map((label) => label.toUpperCase()),
    headers,
    attachmentCount: payload ? attachmentsOf(payload) : 0,
  };
}
