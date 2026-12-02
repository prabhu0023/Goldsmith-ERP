/**
 * Log redaction (EP-37-S2): the one list of fields and patterns that never reach a log line.
 * The api logger, its error reports and alerts run every line through redactLogValue, so a
 * caller cannot leak a password, link, token, session secret, phone, email address or name by
 * passing it in.
 *   - by field name: the value of a redacted key is replaced, whatever it holds; keys naming an
 *     id or a reference (notificationId, tokenReference, templateRef, errorCode) are kept, so the
 *     internal id is logged instead of the person (BR-37-5);
 *   - by pattern: every string is cleaned of URLs (activation and reset links; file:// stack
 *     paths are kept), email addresses,
 *     Indian mobile numbers, bearer credentials and `token=` values.
 */
export const REDACTED = '[redacted]';

const REDACTED_KEY = /password|passwd|link|token|secret|sessionsecret|phone|email|customername|^name$|cookie|authorization/i;

/** Ids and references are what a line should carry instead of the person or the secret. */
const KEPT_KEY = /(?:Id|Ids|Ref|Reference|Code)$/;

const KEPT_KEYS = new Set(['requireEditToken']);

const MAX_DEPTH = 8;

/** True when a field of this name is never logged as is. */
export function isRedactedLogKey(key: string): boolean {
  if (KEPT_KEYS.has(key) || KEPT_KEY.test(key)) return false;
  return REDACTED_KEY.test(key);
}

const TEXT_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/(#?\btoken=)[^\s&"'#]+/gi, `$1${REDACTED}`],
  [/\b(bearer\s+)[^\s"',;]+/gi, `$1${REDACTED}`],
  // file:// is a stack frame's source path, not a link; any other scheme is.
  [/\b(?!file:)[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi, REDACTED],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, REDACTED],
  // An Indian mobile, with or without +91 / 0, as 10 digits or 5 + 5.
  [/(?<![\w+])(?:\+?91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?!\w)/g, REDACTED],
];

/** `text` with links, email addresses, mobile numbers, bearer credentials and token values replaced. */
export function redactLogText(text: string): string {
  let out = text;
  for (const [pattern, replacement] of TEXT_RULES) out = out.replace(pattern, replacement);
  return out;
}

/**
 * A redacted deep copy of `value`, fit for JSON: redacted keys replaced, strings cleaned, an
 * Error as { name, message, stack }, a Date as its ISO time. Nesting stops at depth 8 and a
 * cycle is cut.
 */
export function redactLogValue(value: unknown): unknown {
  return redact(value, 0, new Set());
}

function redact(value: unknown, depth: number, ancestors: Set<object>): unknown {
  if (typeof value === 'string') return redactLogText(value);
  if (typeof value === 'bigint') return value.toString();
  if (value === null || typeof value !== 'object') return typeof value === 'function' || typeof value === 'symbol' ? undefined : value;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (value instanceof Error) {
    return { name: value.name, message: redactLogText(value.message), stack: value.stack === undefined ? undefined : redactLogText(value.stack) };
  }
  if (depth >= MAX_DEPTH) return '[truncated]';
  if (ancestors.has(value)) return '[circular]';
  ancestors.add(value);
  try {
    if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1, ancestors));
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value)) {
      out[key] = isRedactedLogKey(key) && v !== null && v !== undefined ? REDACTED : redact(v, depth + 1, ancestors);
    }
    return out;
  } finally {
    ancestors.delete(value);
  }
}
