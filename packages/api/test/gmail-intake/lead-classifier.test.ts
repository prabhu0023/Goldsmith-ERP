/** Gmail lead automation: the rule-based classifier (design 2.6, FR6). */
import { describe, expect, it } from 'vitest';
import { DEFAULT_LEAD_KEYWORDS, ruleBasedClassifier } from '../../src/gmail-intake/lead-classifier.js';
const input = (subject: string | null, text: string | null) => ({ subject, text, fromAddress: 'customer@example.test' });
describe('ruleBasedClassifier', () => {
  const classifier = ruleBasedClassifier();
  it('says lead with reason keyword when the text has a keyword', async () => {
    expect(await classifier.classify(input(null, 'I want to order 2 bangles'))).toEqual({ isLead: true, reason: 'keyword' });
  });
  it('finds a keyword in the subject alone, in any case', async () => {
    expect((await classifier.classify(input('PRICE for a chain?', 'Hello'))).isLead).toBe(true);
  });
  it('finds a keyword phrase', async () => {
    expect((await classifier.classify(input(null, 'Is the haram IN  STOCK?'))).isLead).toBe(true);
  });
  it('matches whole words only', async () => {
    expect(await classifier.classify(input('Border design', 'The preorder is recorded, customary greetings'))).toEqual({
      isLead: false,
      reason: 'no_keyword',
    });
  });
  it('uses a custom list instead of the default one', async () => {
    const custom = ruleBasedClassifier(['  Haram ', '', 'Nath']);
    expect((await custom.classify(input(null, 'need a haram'))).isLead).toBe(true);
    expect((await custom.classify(input(null, 'I want to order'))).isLead).toBe(false);
  });
  it('says not a lead for empty text and subject, and for an empty keyword list', async () => {
    expect((await classifier.classify(input(null, null))).isLead).toBe(false);
    expect((await classifier.classify(input('', ''))).isLead).toBe(false);
    expect((await ruleBasedClassifier([]).classify(input('order', 'order'))).isLead).toBe(false);
  });
  it('treats a keyword as text, not as a pattern', async () => {
    const custom = ruleBasedClassifier(['a.c']);
    expect((await custom.classify(input(null, 'abc'))).isLead).toBe(false);
    expect((await custom.classify(input(null, 'a.c'))).isLead).toBe(true);
  });
  it('has the design default list', () => {
    expect(DEFAULT_LEAD_KEYWORDS).toContain('in stock');
    expect(DEFAULT_LEAD_KEYWORDS).toHaveLength(19);
  });
});
