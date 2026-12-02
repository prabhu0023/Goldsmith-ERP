import { describe, expect, it } from 'vitest';
import {
  canAdvanceWishStatus,
  checkWishText,
  DomainError,
  fillWishName,
  monthDayOf,
  occasionYear,
  TEMPLATE_TEXT_REFUSED,
  WISH_MAX_SENDERS,
  WISH_MESSAGES,
  WISH_OCCASIONS,
  WISH_SEND_HOUR,
  WISH_STATUSES,
  wishConsentLine,
  wishFirstName,
  wishGroupLine,
  wishMetaBody,
  wishProviderTemplateName,
  wishStatusOfReceipt,
} from '../src/index.js';
const BIRTHDAY =
  'Happy birthday {name}! Warm wishes from all of us at Jai Gulab Dev. Do visit — we would love to show you something special.';
const refusal = (fn: () => void): string => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(DomainError);
    return (e as Error).message;
  }
  throw new Error('not refused');
};
describe('wish rules (EP-33)', () => {
  it('S1: two occasions, four statuses, 9 am and two senders', () => {
    expect(WISH_OCCASIONS).toEqual(['birthday', 'anniversary']);
    expect(WISH_STATUSES).toEqual(['queued', 'sent', 'delivered', 'failed']);
    expect(WISH_SEND_HOUR).toBe(9);
    expect(WISH_MAX_SENDERS).toBe(2);
  });
  it('S8 AC4: a text with no {name}, "{nmae}" or two {name} is refused with the sentence', () => {
    expect(WISH_MESSAGES.nameOnce).toBe('The message must contain {name} once.');
    expect(refusal(() => checkWishText('Happy birthday! Warm wishes.'))).toBe(WISH_MESSAGES.nameOnce);
    expect(refusal(() => checkWishText('Happy birthday {nmae}!'))).toBe(WISH_MESSAGES.nameOnce);
    expect(refusal(() => checkWishText('Happy birthday {name}, {name}!'))).toBe(WISH_MESSAGES.nameOnce);
    expect(refusal(() => checkWishText('Happy birthday {name} from {shop}!'))).toBe(WISH_MESSAGES.nameOnce);
    expect(() => checkWishText(BIRTHDAY)).not.toThrow();
  });
  it('BR-33-7: a text with a price is refused', () => {
    expect(refusal(() => checkWishText('Happy birthday {name}! Rings from ₹ 20,000.'))).toBe(TEMPLATE_TEXT_REFUSED);
  });
  it('S8: the name is the first word, filled once; Meta gets {{1}}', () => {
    expect(wishFirstName('Arjun & Kavya')).toBe('Arjun');
    expect(wishFirstName('  Ravi Kumar ')).toBe('Ravi');
    expect(fillWishName(BIRTHDAY, 'Arjun & Kavya')).toBe(BIRTHDAY.replace('{name}', 'Arjun'));
    expect(wishMetaBody(BIRTHDAY)).toBe(BIRTHDAY.replace('{name}', '{{1}}'));
  });
  it('S8: provider template names per version', () => {
    expect(wishProviderTemplateName('birthday', 1)).toBe('wish_birthday');
    expect(wishProviderTemplateName('anniversary', 1)).toBe('wish_anniversary');
    expect(wishProviderTemplateName('birthday', 3)).toBe('wish_birthday_v3');
  });
  it('S12 AC5: status moves forward only; delivered then sent stays delivered', () => {
    expect(wishStatusOfReceipt('read')).toBe('delivered');
    expect(wishStatusOfReceipt('sent')).toBe('sent');
    expect(canAdvanceWishStatus('queued', 'sent')).toBe(true);
    expect(canAdvanceWishStatus('sent', 'delivered')).toBe(true);
    expect(canAdvanceWishStatus('queued', 'delivered')).toBe(true);
    expect(canAdvanceWishStatus('delivered', 'sent')).toBe(false);
    expect(canAdvanceWishStatus('delivered', 'failed')).toBe(false);
    expect(canAdvanceWishStatus('queued', 'failed')).toBe(true);
    expect(canAdvanceWishStatus('sent', 'failed')).toBe(true);
    expect(canAdvanceWishStatus('failed', 'sent')).toBe(false);
    expect(canAdvanceWishStatus('sent', 'sent')).toBe(false);
  });
  it('S3: the four consent lines', () => {
    expect(wishConsentLine({ optedIn: false, when: 'today', autoSend: true })).toBe(
      'not opted in to WhatsApp · will not auto-send',
    );
    expect(wishConsentLine({ optedIn: true, when: 'today', autoSend: false })).toBe('opted in · auto-send is off');
    expect(wishConsentLine({ optedIn: true, when: 'today', autoSend: true })).toBe(
      'opted in · will auto-send at 9 am unless you send now',
    );
    expect(wishConsentLine({ optedIn: true, when: 'tomorrow', autoSend: true })).toBe(
      'opted in · scheduled for 9 am tomorrow',
    );
  });
  it('S3 AC1, AC2: the group line for one piece, several pieces and none', () => {
    expect(wishGroupLine({ group: 'VIP Bridal', lastPieceName: 'Kundan choker', pieceCount: 1 })).toBe(
      'VIP Bridal · last took home Kundan choker',
    );
    expect(wishGroupLine({ group: 'High net worth', lastPieceName: 'Ruby ring', pieceCount: 4 })).toBe(
      'High net worth · 4 pieces with us',
    );
    expect(wishGroupLine({ group: 'Regular', lastPieceName: null, pieceCount: 0 })).toBe('Regular');
  });
  it('S10: occasion year and month-day come from the date', () => {
    expect(occasionYear('2026-03-14')).toBe(2026);
    expect(monthDayOf('1990-02-29')).toEqual({ month: 2, day: 29 });
    expect(() => occasionYear('14/03/2026')).toThrow();
  });
});
