/**
 * The structured logger (EP-37-S1, S2): line shape, request context, redaction inside the logger,
 * and the S1 non-functional check (under 5 ms per line).
 */
import { describe, expect, it } from 'vitest';
import { createErrorReporter } from '../../src/observability/error-reporter.js';
import { createLogger } from '../../src/observability/logger.js';
import { currentRequestId, newRequestId, runWithContext } from '../../src/observability/request-context.js';

const AT = new Date('2026-11-21T10:00:00.000Z');

function memoryLogger() {
  const lines: string[] = [];
  const logger = createLogger({ write: (l) => lines.push(l), now: () => AT });
  return { logger, lines, parsed: () => lines.map((l) => JSON.parse(l) as Record<string, unknown>) };
}

describe('structured logger (EP-37-S1)', () => {
  it('writes one JSON line with the UTC time and the fields of the current request context', () => {
    const { logger, lines, parsed } = memoryLogger();
    const ctx = { requestId: newRequestId(), service: 'api', operation: 'markLeadLost', actorId: 'u-1', role: 'staff' };
    runWithContext(ctx, () => logger.line({ outcome: 'ok', durationMs: 3 }));
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain('\n');
    expect(parsed()[0]).toEqual({
      time: '2026-11-21T10:00:00.000Z',
      requestId: ctx.requestId,
      service: 'api',
      operation: 'markLeadLost',
      actorId: 'u-1',
      role: 'staff',
      outcome: 'ok',
      durationMs: 3,
    });
  });

  it('a line that names its request id does not borrow the surrounding context', () => {
    const { logger, parsed } = memoryLogger();
    runWithContext({ requestId: 'outer', service: 'api', actorId: 'u-1', role: 'staff' }, () =>
      logger.line({ requestId: null, service: 'live', operation: 'publish', outcome: 'ok' }),
    );
    expect(parsed()[0]).toEqual({ time: AT.toISOString(), requestId: null, service: 'live', operation: 'publish', outcome: 'ok' });
  });

  it('S2: redaction runs inside the logger, whatever the caller passes', () => {
    const { logger, lines } = memoryLogger();
    logger.line({ detail: { password: 'gold2026!', phone: '+91 98410 66666', note: 'ring 9841066666', userId: 'u-7' } });
    logger.error('[x] failed', new Error('mail meena.iyer@example.com failed'));
    const text = lines.join('\n');
    for (const secret of ['gold2026!', '98410', '9841066666', 'meena.iyer@example.com']) expect(text).not.toContain(secret);
    expect(text).toContain('u-7');
  });

  it('S3: an error report carries kind error_report, service api, the release, the request id, message and stack', () => {
    const { logger, parsed } = memoryLogger();
    const report = createErrorReporter({ logger, release: '2026.11.21-1' });
    const requestId = newRequestId();
    runWithContext({ requestId, service: 'api', operation: 'markLeadLost' }, () => report('[api] unexpected error', new TypeError('boom')));
    expect(parsed()[0]).toMatchObject({
      kind: 'error_report',
      requestId,
      service: 'api',
      operation: 'markLeadLost',
      release: '2026.11.21-1',
      outcome: 'error',
      message: '[api] unexpected error: boom',
    });
    expect(String(parsed()[0].stack)).toContain('TypeError: boom');
  });

  it('runWithContext carries the request id across awaits', async () => {
    const id = newRequestId();
    const seen = await runWithContext({ requestId: id, service: 'jobs' }, async () => {
      await new Promise((r) => setTimeout(r, 1));
      return currentRequestId();
    });
    expect(seen).toBe(id);
    expect(currentRequestId()).toBeUndefined();
  });

  it('NFR: a request line costs well under 5 ms on average (1000 lines)', () => {
    const logger = createLogger({ write: () => {} });
    const ctx = { requestId: newRequestId(), service: 'api', operation: 'markLeadLost', actorId: 'u-1', role: 'staff' };
    const n = 1000;
    const started = performance.now();
    runWithContext(ctx, () => {
      for (let i = 0; i < n; i++) logger.line({ outcome: 'ok', durationMs: i, detail: { leadId: 'LD-2026-213', note: 'Customer went elsewhere.' } });
    });
    const averageMs = (performance.now() - started) / n;
    expect(averageMs).toBeLessThan(5);
  });
});
