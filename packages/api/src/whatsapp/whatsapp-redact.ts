/**
 * The one redaction step for WhatsApp provider logs and stored failure reasons (EP-12-S11 AC3):
 * each secret value, also written with spaces between digit groups ("480 913"), becomes
 * [redacted]; then the job error rules (src/jobs/redact-error-text.ts) remove phones, emails,
 * URLs, tokens and codes.
 */
import { redactErrorText } from '../jobs/redact-error-text.js';
const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A pattern for the secret that also matches its digits split by spaces or dashes. */
function secretPattern(secret: string): RegExp {
  const digits = secret.replace(/[\s-]/g, '');
  if (/^\d+$/.test(digits)) return new RegExp(digits.split('').join('[\\s-]?'), 'g');
  return new RegExp(escapeRegExp(secret), 'g');
}
export function redactWhatsAppText(text: unknown, secrets: readonly string[] = []): string {
  let out = text instanceof Error ? text.message : String(text);
  for (const secret of secrets) {
    if (secret.trim() === '') continue;
    out = out.replace(secretPattern(secret), '[redacted]');
  }
  return redactErrorText(out);
}
