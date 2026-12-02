import { describe, expect, it } from 'vitest';
import { fakeApi, flush, ok } from '../query/test-support';
import { ERROR_REPEAT_MS, type ErrorTarget, installErrorReporter, MAX_ERROR_REPORTS } from './error-reporter';
function fakeTarget() {
  const listeners = new Map<string, Set<(event: Event) => void>>();
  const target: ErrorTarget = {
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)?.add(fn);
    },
    removeEventListener: (type, fn) => void listeners.get(type)?.delete(fn),
  };
  const fire = (type: string, event: object) => {
    for (const fn of [...(listeners.get(type) ?? [])]) fn(event as Event);
  };
  return { target, fire, count: () => [...listeners.values()].reduce((n, s) => n + s.size, 0) };
}
describe('error reporter (EP-37-S3)', () => {
  it('reports an uncaught error and an unhandled rejection with the open route', async () => {
    const fake = fakeApi();
    fake.on('createClientErrorReport', () => ok({ ok: true }));
    const t = fakeTarget();
    let route: 'stock-out' | 'k-jobs' = 'stock-out';
    installErrorReporter({ api: fake.api, currentRoute: () => route, target: t.target });
    const err = new TypeError("Cannot read properties of undefined (reading 'tagNo')");
    t.fire('error', { message: err.message, error: err });
    route = 'k-jobs';
    t.fire('unhandledrejection', { reason: 'Load failed' });
    await flush();
    const inputs = fake.callsOf('createClientErrorReport').map((c) => c.input as Record<string, unknown>);
    expect(inputs[0]).toMatchObject({ routeId: 'stock-out', source: 'error', message: "TypeError: Cannot read properties of undefined (reading 'tagNo')" });
    expect(String(inputs[0].stack)).toContain('TypeError');
    expect(inputs[1]).toEqual({ routeId: 'k-jobs', source: 'unhandledrejection', message: 'Load failed' });
  });
  it('caps the message and stack to what the operation accepts, and never sends an empty message', async () => {
    const fake = fakeApi();
    fake.on('createClientErrorReport', () => ok({ ok: true }));
    const t = fakeTarget();
    installErrorReporter({ api: fake.api, currentRoute: () => 'today', target: t.target });
    const big = new Error('x'.repeat(2000));
    big.stack = 's'.repeat(9000);
    t.fire('error', { message: big.message, error: big });
    t.fire('error', { message: '', error: null });
    await flush();
    const [first, second] = fake.callsOf('createClientErrorReport').map((c) => c.input as { message: string; stack?: string });
    expect(first.message).toHaveLength(1000);
    expect(first.stack).toHaveLength(8000);
    expect(second.message).toBe('Script error');
  });
  it('sends a repeated error once per minute and at most 10 reports a minute', async () => {
    const fake = fakeApi();
    fake.on('createClientErrorReport', () => ok({ ok: true }));
    const t = fakeTarget();
    let at = 1_000_000;
    let route: 'today' | 'k-jobs' = 'today';
    installErrorReporter({ api: fake.api, currentRoute: () => route, target: t.target, now: () => at });
    const boom = (message = 'Boom') => t.fire('error', { message, error: new Error(message) });
    for (let i = 0; i < 50; i += 1) boom();
    route = 'k-jobs';
    boom();
    await flush();
    expect(fake.callsOf('createClientErrorReport').map((c) => (c.input as { routeId: string }).routeId)).toEqual(['today', 'k-jobs']);
    for (let i = 0; i < 20; i += 1) boom(`Error ${i}`);
    await flush();
    expect(fake.callsOf('createClientErrorReport')).toHaveLength(MAX_ERROR_REPORTS);
    at += ERROR_REPEAT_MS;
    boom();
    await flush();
    expect(fake.callsOf('createClientErrorReport')).toHaveLength(MAX_ERROR_REPORTS + 1);
  });
  it('stops listening when removed, and a failed report raises nothing', async () => {
    const fake = fakeApi();
    fake.on('createClientErrorReport', () => {
      throw new Error('network down');
    });
    const t = fakeTarget();
    const remove = installErrorReporter({ api: fake.api, currentRoute: () => 'today', target: t.target });
    t.fire('error', { message: 'Boom', error: new Error('Boom') });
    await flush();
    expect(fake.calls).toHaveLength(1);
    remove();
    expect(t.count()).toBe(0);
  });
});
