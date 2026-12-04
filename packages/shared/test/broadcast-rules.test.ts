import { describe, expect, it } from 'vitest';
import {
  AUDIENCES,
  BROADCAST_MESSAGES,
  BROADCAST_STATUSES,
  checkBroadcastText,
  CUSTOMER_GROUPS,
  DomainError,
  fillBroadcastName,
  fillWishName,
  holdsPrice,
  RECIPIENT_STATUSES,
  shopLocalToUtc,
  SHOWCASE_LINK_DAYS,
} from '../src/index.js';
const NEW_ARRIVALS = 'Namaste {name}, new pieces have just arrived at Jai Gulab Dev. Come and see them whenever you are free.';
const refusal = (fn: () => void): string => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(DomainError);
    return (e as Error).message;
  }
  throw new Error('not refused');
};
describe('broadcast rules (EP-34)', () => {
  it('S1: the statuses, the recipient statuses and the audiences', () => {
    expect(BROADCAST_STATUSES).toEqual(['draft', 'scheduled', 'sending', 'sent', 'failed']);
    expect(RECIPIENT_STATUSES).toEqual(['queued', 'sent', 'delivered', 'read', 'failed', 'skipped']);
    expect(AUDIENCES).toEqual(['All', ...CUSTOMER_GROUPS]);
    expect(SHOWCASE_LINK_DAYS).toBe(14);
  });
  it('S4: the sentences the screens show', () => {
    expect(BROADCAST_MESSAGES.writeMessage).toBe('Write the message.');
    expect(BROADCAST_MESSAGES.notInStock('TAG-9040')).toBe('TAG-9040 is not in stock, so it cannot be shown.');
    expect(BROADCAST_MESSAGES.waitingApproval).toBe('Waiting for WhatsApp approval');
    expect(BROADCAST_MESSAGES.quietHours).toBe('WhatsApp quiet hours run from 21:00 to 09:00, so no broadcast was sent.');
    expect(BROADCAST_MESSAGES.notOptedIn('Meera')).toBe('Meera is not opted in to WhatsApp, so nothing was sent.');
    for (const message of Object.values(BROADCAST_MESSAGES)) {
      expect(holdsPrice(typeof message === 'string' ? message : message('x'))).toBe(false);
    }
  });
  it('S4 AC3: {name} becomes the first name, the same way a wish does', () => {
    expect(fillBroadcastName(NEW_ARRIVALS, 'Meera')).toBe(
      'Namaste Meera, new pieces have just arrived at Jai Gulab Dev. Come and see them whenever you are free.',
    );
    expect(fillBroadcastName(NEW_ARRIVALS, 'Priya Malhotra')).toMatch(/^Namaste Priya,/);
    expect(fillBroadcastName(NEW_ARRIVALS, '  Arjun & Kavya ')).toMatch(/^Namaste Arjun,/);
    expect(fillBroadcastName(NEW_ARRIVALS, 'Meera Shah')).toBe(fillWishName(NEW_ARRIVALS, 'Meera Shah'));
    expect(fillBroadcastName('{name} and {name}', 'Meera $& Shah')).toBe('Meera and Meera');
  });
  it('S4: {name} is the only placeholder and no price is allowed', () => {
    expect(() => checkBroadcastText(NEW_ARRIVALS)).not.toThrow();
    expect(() => checkBroadcastText('')).not.toThrow();
    expect(refusal(() => checkBroadcastText('Namaste {customer}'))).toBe(BROADCAST_MESSAGES.placeholder);
    expect(refusal(() => checkBroadcastText('Namaste {name}, now ₹5,000'))).toMatch(/no price/);
  });
});

describe('shopLocalToUtc (EP-34-S10)', () => {
  it('turns a shop-local date and time (Asia/Kolkata) into UTC', () => {
    expect(new Date(shopLocalToUtc('2026-10-31T18:00') as number).toISOString()).toBe('2026-10-31T12:30:00.000Z');
    expect(new Date(shopLocalToUtc('2026-03-14T00:15') as number).toISOString()).toBe('2026-03-13T18:45:00.000Z');
  });
  it('refuses text that is not a real date and time', () => {
    for (const bad of ['', 'tomorrow', '2026-10-31 18:00', '2026-02-30T10:00', '2026-10-31T24:00', '2026-10-31T10:60', '2026-10-31T18:00:00']) {
      expect(shopLocalToUtc(bad), bad).toBeNull();
    }
  });
});
