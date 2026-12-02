import { describe, expect, it } from 'vitest';
import { isRedactedLogKey, REDACTED, redactLogText, redactLogValue } from '../src/index.js';

describe('log redaction (EP-37-S2)', () => {
  it('AC3: phone, email, password, link, token, sessionSecret, customerName and name are redacted; the id is kept', () => {
    const line = redactLogValue({
      userId: 'b5d3c1e2-0000-4000-8000-000000000001',
      phone: '+91 98410 66666',
      email: 'meena.iyer@example.com',
      password: 'Meena-sets-2026',
      link: 'http://localhost:3000/activate#token=abc',
      token: 'f3a9c0d1e2',
      sessionSecret: 'test-only-session-secret-0123456789abcdef',
      customerName: 'Priya Sharma',
      name: 'Priya Sharma',
    });
    expect(line).toEqual({
      userId: 'b5d3c1e2-0000-4000-8000-000000000001',
      phone: REDACTED,
      email: REDACTED,
      password: REDACTED,
      link: REDACTED,
      token: REDACTED,
      sessionSecret: REDACTED,
      customerName: REDACTED,
      name: REDACTED,
    });
  });

  it('keeps ids, references and codes: tokenReference, templateRef, notificationId, errorCode, requireEditToken', () => {
    for (const key of ['tokenReference', 'templateRef', 'notificationId', 'userIds', 'errorCode', 'requireEditToken']) {
      expect(isRedactedLogKey(key), key).toBe(false);
    }
    for (const key of ['Password', 'resetLink', 'editToken', 'phoneE164', 'Authorization', 'cookie', 'passwd']) {
      expect(isRedactedLogKey(key), key).toBe(true);
    }
    expect(redactLogValue({ tokenReference: 'TOK-2026-00012' })).toEqual({ tokenReference: 'TOK-2026-00012' });
  });

  it('AC4: a 10-digit Indian mobile in free text is redacted, in any of its usual forms', () => {
    for (const phone of ['9841066666', '98410 66666', '+91 98410 66666', '+919841066666', '09841066666']) {
      expect(redactLogText(`Call ${phone} back`), phone).toBe(`Call ${REDACTED} back`);
    }
    expect(redactLogValue({ detail: { note: 'customer on 9841066666' } })).toEqual({ detail: { note: `customer on ${REDACTED}` } });
  });

  it('redacts links, email addresses, bearer credentials and token values in text', () => {
    expect(redactLogText('reset at http://localhost:3000/reset#token=s3cr3t now')).toBe(`reset at ${REDACTED} now`);
    expect(redactLogText('mail meena.iyer@example.com')).toBe(`mail ${REDACTED}`);
    expect(redactLogText('Authorization: Bearer abc.def.ghi')).toBe(`Authorization: Bearer ${REDACTED}`);
    expect(redactLogText('sent token=abc123&x=1')).toBe(`sent token=${REDACTED}&x=1`);
  });

  it('leaves request ids, times, codes and stack paths readable', () => {
    const text = 'req 7f3e9a10-1234-4abc-9def-981234567890 at 2026-11-21T10:00:00.000Z for LD-2026-213 (file:///app/src/x.ts:12:3)';
    expect(redactLogText(text)).toBe(text);
  });

  it('turns an Error into name, message and stack, redacted; cuts cycles and deep nesting', () => {
    const err = new Error('send failed for +91 98410 66666');
    const out = redactLogValue({ err }) as { err: { name: string; message: string; stack: string } };
    expect(out.err.name).toBe('Error');
    expect(out.err.message).toBe(`send failed for ${REDACTED}`);
    expect(out.err.stack).not.toContain('98410');
    const cyclic: Record<string, unknown> = { a: 1 };
    cyclic.self = cyclic;
    expect(redactLogValue(cyclic)).toEqual({ a: 1, self: '[circular]' });
    let deep: Record<string, unknown> = { leaf: true };
    for (let i = 0; i < 12; i++) deep = { next: deep };
    expect(JSON.stringify(redactLogValue(deep))).toContain('[truncated]');
  });

  it('AC5: the suite fails if a value reaches the output (control)', () => {
    const output = JSON.stringify(redactLogValue({ password: 'gold2026!', detail: 'ring 9841066666' }));
    expect(output).not.toContain('gold2026!');
    expect(output).not.toContain('9841066666');
  });
});
