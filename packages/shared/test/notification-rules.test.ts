import { describe, expect, it } from 'vitest';
import {
  canAdvanceStatus,
  contract,
  DELIVERY_STATUSES,
  formatShopTime,
  MissingVariableError,
  NOTICE_GROUPS,
  NOTIFICATION_CHANNELS,
  OPERATION_AUDIT_KINDS,
  refusalFor,
  renderTemplate,
  roleMay,
  routeChannels,
  templateVariables,
  unitsToMg,
  whatsappSendAt,
} from '../src/index.js';

describe('notification rules (EP-11-S1, S2)', () => {
  it('S1: the four groups, three channels and five statuses', () => {
    expect(NOTICE_GROUPS).toEqual(['signature', 'stopped', 'late', 'info']);
    expect(NOTIFICATION_CHANNELS).toEqual(['app', 'whatsapp', 'email']);
    expect(DELIVERY_STATUSES).toEqual(['queued', 'sent', 'delivered', 'read', 'failed']);
  });

  it('S2 AC1: renders the parcel-stopped template as on mockup 13', () => {
    expect(
      renderTemplate('{batchId} will not weigh up · {shortMg} mg short', { batchId: 'BATCH-2026-044', shortMg: 1380 }),
    ).toBe('BATCH-2026-044 will not weigh up · 138 mg short');
  });

  it('S2 AC2: weights stored as integer units show as grams with 4 decimals', () => {
    expect(renderTemplate('{actualG} g vs {expectedG} g expected', { actualG: 4471620, expectedG: 4473000 })).toBe(
      '447.1620 g vs 447.3000 g expected',
    );
  });

  it('milligrams from units with integer maths', () => {
    expect(unitsToMg(1380)).toBe('138');
    expect(unitsToMg(1385)).toBe('138.5');
    expect(unitsToMg(-5)).toBe('-0.5');
    expect(() => unitsToMg(1.5)).toThrow(RangeError);
  });

  it('S2 AC4: a missing variable fails with "missing variable"', () => {
    expect(() => renderTemplate('{batchId} stopped', {})).toThrow(MissingVariableError);
    expect(() => renderTemplate('{batchId} stopped', {})).toThrow('missing variable');
  });

  it('S2 rule: values are HTML-escaped for email only', () => {
    const vars = { note: '<b>Tom & "Jerry"</b>' };
    expect(renderTemplate('Note: {note}', vars)).toBe('Note: <b>Tom & "Jerry"</b>');
    expect(renderTemplate('Note: {note}', vars, { html: true })).toBe('Note: &lt;b&gt;Tom &amp; &quot;Jerry&quot;&lt;/b&gt;');
  });

  it('lists the variables a template uses', () => {
    expect(templateVariables('{a} and {b} and {a}')).toEqual(['a', 'b']);
  });
});

describe('delivery status order (EP-11-S13)', () => {
  it('moves only forward; failed is final', () => {
    expect(canAdvanceStatus('queued', 'sent')).toBe(true);
    expect(canAdvanceStatus('sent', 'delivered')).toBe(true);
    expect(canAdvanceStatus('delivered', 'read')).toBe(true);
    expect(canAdvanceStatus('sent', 'read')).toBe(true);
    expect(canAdvanceStatus('read', 'delivered')).toBe(false);
    expect(canAdvanceStatus('delivered', 'delivered')).toBe(false);
    expect(canAdvanceStatus('sent', 'failed')).toBe(true);
    expect(canAdvanceStatus('read', 'failed')).toBe(false);
    for (const to of DELIVERY_STATUSES) expect(canAdvanceStatus('failed', to)).toBe(false);
  });
});

describe('WhatsApp quiet hours 21:00-09:00 Asia/Kolkata', () => {
  const ist = (text: string) => new Date(text).getTime();
  it('holds a send made in the evening or the night until 09:00 shop time', () => {
    expect(formatShopTime(whatsappSendAt(ist('2026-11-21T22:00:00+05:30')))).toBe('2026-11-22T09:00:00.000+05:30');
    expect(formatShopTime(whatsappSendAt(ist('2026-11-21T21:00:00+05:30')))).toBe('2026-11-22T09:00:00.000+05:30');
    expect(formatShopTime(whatsappSendAt(ist('2026-11-22T03:15:00+05:30')))).toBe('2026-11-22T09:00:00.000+05:30');
  });
  it('sends at once during the day', () => {
    expect(whatsappSendAt(ist('2026-11-21T09:00:00+05:30'))).toBe(ist('2026-11-21T09:00:00+05:30'));
    expect(whatsappSendAt(ist('2026-11-21T20:59:00+05:30'))).toBe(ist('2026-11-21T20:59:00+05:30'));
  });
});

describe('channel routing (EP-11-S9, S12 AC3, S13 AC4)', () => {
  const seed = { whatsapp: true, app: true, email: false };
  it('S9 AC1: the seed gives whatsapp and app, no email', () => {
    expect(routeChannels({ group: 'signature', channels: seed, hasEmail: true, whatsappRef: 'jgd_parcel_mismatch' })).toEqual([
      'app',
      'whatsapp',
    ]);
  });
  it('S9 AC2: email switched on adds an email row', () => {
    expect(
      routeChannels({ group: 'signature', channels: { ...seed, email: true }, hasEmail: true, whatsappRef: 'x' }),
    ).toEqual(['app', 'whatsapp', 'email']);
  });
  it('S9 AC3: every channel off still gives the app row', () => {
    expect(
      routeChannels({ group: 'late', channels: { whatsapp: false, app: false, email: false }, hasEmail: true, whatsappRef: 'x' }),
    ).toEqual(['app']);
  });
  it('S9 AC4: the info group goes to the app only', () => {
    expect(routeChannels({ group: 'info', channels: { whatsapp: true, app: true, email: true }, hasEmail: true, whatsappRef: 'x' })).toEqual([
      'app',
    ]);
  });
  it('S12 AC3 and S13 AC4: no address means no email, no template reference means no whatsapp', () => {
    expect(
      routeChannels({ group: 'stopped', channels: { whatsapp: true, app: true, email: true }, hasEmail: false, whatsappRef: null }),
    ).toEqual(['app']);
  });
});

describe('notification operations (EP-11-S10, S11, S13 AC5)', () => {
  it('everyone lists and marks their own; only the owner reads delivery status', () => {
    for (const role of ['owner', 'staff', 'karigar'] as const) {
      expect(roleMay(role, 'listMyNotifications')).toBe(true);
      expect(roleMay(role, 'markNotificationRead')).toBe(true);
    }
    expect(roleMay('owner', 'readNotificationDelivery')).toBe(true);
    expect(roleMay('staff', 'readNotificationDelivery')).toBe(false);
    expect(roleMay('karigar', 'readNotificationDelivery')).toBe(false);
    expect(refusalFor('readNotificationDelivery')).toBe('Only the owner can see whether a message was delivered.');
  });
  it('S1 AC5: there is no Create Notification or Update Delivery status operation', () => {
    expect(Object.hasOwn(contract, 'createNotification')).toBe(false);
    expect(Object.hasOwn(contract, 'updateDeliveryStatus')).toBe(false);
    expect(OPERATION_AUDIT_KINDS.markNotificationRead).toBeNull();
  });
  it('S10 rule: grouping is a boolean option on the list', () => {
    expect(contract.listMyNotifications.input.safeParse({ grouped: true }).success).toBe(true);
    expect(contract.listMyNotifications.input.safeParse({ grouped: 'yes' }).success).toBe(false);
  });
});
