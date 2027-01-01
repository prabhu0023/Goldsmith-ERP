/**
 * The lead classifier (Gmail lead automation, design 2.4 and 2.6; FR6). `LeadClassifier` is the
 * seam for a later LLM implementation: it is asynchronous and returns a verdict with a short reason
 * code. The rule-based one tests each keyword as a whole word or phrase in the subject plus text.
 * The text is untrusted input; a verdict reason is a code, never message content.
 */
export interface ClassifierInput {
  subject: string | null;
  text: string | null;
  fromAddress: string;
}
export interface ClassifierVerdict {
  isLead: boolean;
  /** Short code for logs and tests, e.g. 'keyword' or 'no_keyword'. Never message content. */
  reason: string;
}
export interface LeadClassifier {
  classify(input: ClassifierInput): Promise<ClassifierVerdict>;
}
/** The order-inquiry words; GMAIL_INTAKE_KEYWORDS replaces the list entirely. */
export const DEFAULT_LEAD_KEYWORDS: readonly string[] = [
  'order',
  'orders',
  'ordering',
  'enquiry',
  'inquiry',
  'quotation',
  'quote',
  'price',
  'pricing',
  'estimate',
  'availability',
  'available',
  'in stock',
  'buy',
  'purchase',
  'made to order',
  'custom',
  'customised',
  'customized',
];
const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function ruleBasedClassifier(keywords: readonly string[] = DEFAULT_LEAD_KEYWORDS): LeadClassifier {
  const patterns = keywords
    .map((k) => k.trim().toLowerCase())
    .filter((k) => k !== '')
    .map((k) => new RegExp(`(?<![a-z0-9_])${escapeRegExp(k).replace(/\s+/g, '\\s+')}(?![a-z0-9_])`));
  return {
    async classify({ subject, text }) {
      const haystack = `${subject ?? ''}\n${text ?? ''}`.toLowerCase();
      return patterns.some((p) => p.test(haystack)) ? { isLead: true, reason: 'keyword' } : { isLead: false, reason: 'no_keyword' };
    },
  };
}
