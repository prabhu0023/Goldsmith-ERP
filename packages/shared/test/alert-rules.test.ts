import { describe, expect, it } from 'vitest';
import { ALERT_KINDS, SEND_MESSAGE_KINDS, sendMessageKind } from '../src/index.js';

describe('alert rules (EP-37-S5, S6)', () => {
  it('names the message kind of a failed send: edit token, wish, broadcast, else alert', () => {
    expect(sendMessageKind('edit_token')).toBe('edit token');
    expect(sendMessageKind('edit_token_send')).toBe('edit token');
    expect(sendMessageKind('wish_birthday')).toBe('wish');
    expect(sendMessageKind('broadcast')).toBe('broadcast');
    expect(sendMessageKind('broadcast_offer')).toBe('broadcast');
    expect(sendMessageKind('parcel_mismatch')).toBe('alert');
    expect(sendMessageKind('ops_alert')).toBe('alert');
    expect(SEND_MESSAGE_KINDS).toEqual(['edit token', 'wish', 'broadcast', 'alert']);
  });

  it('every alert kind is letters and underscores only', () => {
    for (const kind of ALERT_KINDS) expect(kind).toMatch(/^[a-z_]+$/);
    expect(ALERT_KINDS).toContain('backup_failed');
  });
});
