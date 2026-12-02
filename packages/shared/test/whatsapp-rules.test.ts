import { describe, expect, it } from 'vitest';
import {
  AUDIT_ACTION_ENTITY,
  AUDIT_ACTION_LABELS,
  AUDIT_ENTITY_TYPES,
  checkTemplateText,
  contract,
  DomainError,
  holdsPrice,
  isOptOutKeyword,
  metaTemplateCategory,
  OPERATION_AUDIT_KINDS,
  RECIPIENT_TYPES,
  refusalFor,
  roleMay,
  TEMPLATE_PURPOSES,
  TEMPLATE_STATUSES,
  TEMPLATE_TEXT_REFUSED,
  templateVariableCount,
  WHATSAPP_WINDOW_HOURS,
  windowEndsAt,
} from '../src/index.js';
describe('WhatsApp rules (EP-12)', () => {
  it('S2: the five purposes, three statuses and two recipient types', () => {
    expect(TEMPLATE_PURPOSES).toEqual(['edit_token', 'alert', 'wish', 'broadcast', 'catalogue']);
    expect(TEMPLATE_STATUSES).toEqual(['pending', 'approved', 'rejected']);
    expect(RECIPIENT_TYPES).toEqual(['user', 'customer']);
  });
  it('counts Meta positional variables by the highest {{n}}', () => {
    expect(templateVariableCount('JGD: confirm edit to {{1}}. Token {{2}}')).toBe(2);
    expect(templateVariableCount('{{3}} then {{1}}')).toBe(3);
    expect(templateVariableCount('No variables')).toBe(0);
  });
  it('S2 AC5: refuses a non-English template or one with a price', () => {
    expect(() => checkTemplateText('en', 'JGD: confirm edit to {{1}}. Token {{2}}')).not.toThrow();
    for (const [language, body] of [
      ['hi', 'Happy birthday {{1}}'],
      ['en', 'Necklace now ₹ 45,000'],
      ['en', 'Only Rs. 4500 today'],
      ['en', 'Only Rs 4500 today'],
      ['en', 'Pay 4500 INR'],
      ['en', 'Save 500 rupees'],
      ['en', 'Price drop on {{1}}'],
    ] as const) {
      expect(() => checkTemplateText(language, body)).toThrow(DomainError);
      expect(() => checkTemplateText(language, body)).toThrow(TEMPLATE_TEXT_REFUSED);
    }
    expect(TEMPLATE_TEXT_REFUSED).toBe('WhatsApp templates in v1 are English only and carry no price.');
    expect(holdsPrice('Priced items')).toBe(false);
  });
  it('S10: an opt-out keyword is the whole trimmed text, any case', () => {
    expect(isOptOutKeyword(' stop ', ['STOP'])).toBe(true);
    expect(isOptOutKeyword('Stop', ['STOP'])).toBe(true);
    expect(isOptOutKeyword('please stop', ['STOP'])).toBe(false);
    expect(isOptOutKeyword('', ['STOP'])).toBe(false);
    expect(isOptOutKeyword('unsubscribe', ['STOP', 'Unsubscribe'])).toBe(true);
  });
  it('S4: the conversation window is 24 hours from the customer message', () => {
    expect(WHATSAPP_WINDOW_HOURS).toBe(24);
    const at = Date.parse('2026-12-01T12:30:00Z');
    expect(new Date(windowEndsAt(at)).toISOString()).toBe('2026-12-02T12:30:00.000Z');
  });
  it('S2: the edit token is an authentication template', () => {
    expect(metaTemplateCategory('edit_token')).toBe('AUTHENTICATION');
    expect(metaTemplateCategory('alert')).toBe('UTILITY');
    expect(metaTemplateCategory('wish')).toBe('MARKETING');
    expect(metaTemplateCategory('broadcast')).toBe('MARKETING');
    expect(metaTemplateCategory('catalogue')).toBe('MARKETING');
  });
  it('S2 AC4: registering and listing templates is owner only; a message status is shop floor', () => {
    for (const op of ['createWhatsAppTemplate', 'listWhatsAppTemplates'] as const) {
      expect(roleMay('owner', op)).toBe(true);
      expect(roleMay('staff', op)).toBe(false);
      expect(roleMay('karigar', op)).toBe(false);
      expect(refusalFor(op)).toBe('Only the owner can register and list WhatsApp templates.');
    }
    expect(roleMay('owner', 'readWhatsAppMessageStatus')).toBe(true);
    expect(roleMay('staff', 'readWhatsAppMessageStatus')).toBe(true);
    expect(roleMay('karigar', 'readWhatsAppMessageStatus')).toBe(false);
  });
  it('S3 AC6, S4 AC4: sends are not contract operations', () => {
    expect(Object.keys(contract)).not.toContain('sendWhatsAppTemplate');
    expect(Object.keys(contract)).not.toContain('sendWhatsAppSession');
  });
  it('S2: registering writes the template-registered kind; status changes are System entries', () => {
    expect(OPERATION_AUDIT_KINDS.createWhatsAppTemplate).toEqual(['whatsapp_template_registered']);
    expect(OPERATION_AUDIT_KINDS.listWhatsAppTemplates).toBeNull();
    expect(OPERATION_AUDIT_KINDS.readWhatsAppMessageStatus).toBeNull();
    expect(AUDIT_ACTION_LABELS.whatsapp_template_registered).toBe('WhatsApp template registered');
    expect(AUDIT_ACTION_LABELS.whatsapp_template_status_changed).toBe('WhatsApp template status changed');
    expect(AUDIT_ACTION_ENTITY.whatsapp_template_status_changed).toBe('whatsapp_template');
    expect(AUDIT_ENTITY_TYPES).toContain('whatsapp_template');
  });
});
