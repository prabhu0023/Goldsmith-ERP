/** Opt-out reply matching (EP-39-S5 AC2). */
import { describe, expect, it } from 'vitest';
import { DEFAULT_OPT_OUT_WORDS, isOptOutReply } from '../src/index.js';

describe('isOptOutReply (EP-39-S5 AC2)', () => {
  it('matches the whole message after trimming, ignoring case', () => {
    for (const text of ['STOP', ' stop ', 'Stop', '\nsToP\t']) expect(isOptOutReply(text, DEFAULT_OPT_OUT_WORDS), text).toBe(true);
  });
  it('does not match a sentence that contains the word, or an empty message', () => {
    for (const text of ["please don't stop the order", 'stop please', 'STOPPED', '', '   ']) {
      expect(isOptOutReply(text, DEFAULT_OPT_OUT_WORDS), text).toBe(false);
    }
  });
  it('uses the configured word list', () => {
    expect(isOptOutReply('unsubscribe', ['STOP', 'Unsubscribe'])).toBe(true);
    expect(isOptOutReply('stop', ['UNSUBSCRIBE'])).toBe(false);
  });
});
