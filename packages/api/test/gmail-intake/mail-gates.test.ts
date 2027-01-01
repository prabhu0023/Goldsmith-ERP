/** Gmail lead automation: the transport gates (design 2.7 step 1, FR5, FR10). */
import { describe, expect, it } from 'vitest';
import { gateVerdict } from '../../src/gmail-intake/mail-gates.js';
import { aMail, MAILBOX } from './gmail-test-helpers.js';
describe('gateVerdict', () => {
  it('lets a clean mail from a customer through', () => {
    expect(gateVerdict(aMail(), MAILBOX)).toBeNull();
    expect(gateVerdict(aMail({ labels: ['INBOX', 'UNREAD', 'CATEGORY_PERSONAL'] }), MAILBOX)).toBeNull();
    expect(gateVerdict(aMail({ headers: { 'auto-submitted': 'no' } }), MAILBOX)).toBeNull();
  });
  it('ignores a mail with no usable From address', () => {
    expect(gateVerdict(aMail({ from: { address: null, name: 'Someone' } }), MAILBOX)).toBe('no_sender');
    expect(gateVerdict(aMail({ from: { address: 'not an address', name: null } }), MAILBOX)).toBe('no_sender');
    expect(gateVerdict(aMail({ from: { address: `${'a'.repeat(250)}@example.test`, name: null } }), MAILBOX)).toBe('no_sender');
  });
  it('ignores a mail from the mailbox itself, by case, and by dots or +tag for gmail.com', () => {
    expect(gateVerdict(aMail({ from: { address: MAILBOX.toUpperCase(), name: null } }), MAILBOX)).toBe('self');
    expect(gateVerdict(aMail({ from: { address: 'Sri.Jewels+x@gmail.com', name: null } }), 'srijewels@gmail.com')).toBe('self');
  });
  it.each(['SENT', 'DRAFT', 'SPAM', 'TRASH', 'CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_FORUMS', 'CATEGORY_UPDATES'])(
    'ignores the label %s',
    (label) => {
      expect(gateVerdict(aMail({ labels: ['INBOX', label] }), MAILBOX)).toBe('label');
    },
  );
  it.each([
    ['Auto-Submitted other than no', { 'auto-submitted': 'auto-replied' }],
    ['Precedence bulk', { precedence: 'bulk' }],
    ['Precedence list', { precedence: 'List' }],
    ['Precedence junk', { precedence: 'junk' }],
    ['List-Id', { 'list-id': '<news.example.test>' }],
    ['List-Unsubscribe', { 'list-unsubscribe': '<mailto:u@example.test>' }],
    ['X-Autoreply', { 'x-autoreply': 'yes' }],
  ])('ignores a mail with %s as automated', (_name, headers) => {
    expect(gateVerdict(aMail({ headers }), MAILBOX)).toBe('automated');
  });
  it.each(['no-reply@shop.example', 'noreply@shop.example', 'NoReply+abc@shop.example', 'mailer-daemon@example.test', 'postmaster@example.test'])(
    'ignores the automated sender %s',
    (address) => {
      expect(gateVerdict(aMail({ from: { address, name: null } }), MAILBOX)).toBe('automated');
    },
  );
  it('does not take an ordinary name that only contains reply for an automated sender', () => {
    expect(gateVerdict(aMail({ from: { address: 'reply.to.ramesh@example.test', name: null } }), MAILBOX)).toBeNull();
  });
});
