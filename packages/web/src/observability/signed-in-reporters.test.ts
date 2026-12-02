import { describe, expect, it, vi } from 'vitest';
import { fakeLive, fakeTimers, flush } from '../query/test-support';
import { createSignedInRuntime, type LiveHandle } from '../shell/signed-in-runtime';
import type { ErrorTarget } from './error-reporter';
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
describe('signed-in runtime wiring (EP-37-S3, S7)', () => {
  it('reports sampled live events after a timer turn, names the current route in error reports, and stops both', async () => {
    const clock = fakeTimers();
    const fetchFn = vi.fn(async (_url: string, _init?: RequestInit) => json(200, { ok: true }));
    const listeners = new Map<string, (event: Event) => void>();
    const target: ErrorTarget = {
      addEventListener: (type, fn) => void listeners.set(type, fn),
      removeEventListener: (type, fn) => {
        if (listeners.get(type) === fn) listeners.delete(type);
      },
    };
    const fireError = (message: string) => listeners.get('error')?.({ message, error: new Error(message) } as unknown as Event);
    const runtime = createSignedInRuntime({
      userId: 'u-me',
      onSessionEnded: () => {},
      timers: clock.timers,
      now: clock.now,
      fetchFn,
      windowLike: null,
      initialRoute: 'k-jobs',
      errorTarget: target,
      sampleRates: { liveEvent: 1, screenLoad: 1 },
    });
    const l = fakeLive('open');
    const detach = runtime.attach(l.live as LiveHandle);
    l.push('parcel.handed_over', {}, { catchUp: true });
    expect(fetchFn).not.toHaveBeenCalled();
    await clock.advance(0);
    const bodies = () => fetchFn.mock.calls.map(([url, init]) => [url, JSON.parse(String(init?.body))]);
    expect(bodies()).toEqual([
      ['/api/ops/createClientTiming', { timing: expect.objectContaining({ type: 'live_event', seq: 1, eventName: 'Parcel handed over by karigar', catchUp: true }) }],
    ]);
    fireError('Boom');
    runtime.setRoute('stock-out');
    fireError('Again');
    await flush();
    expect(bodies().slice(1).map(([, body]) => body.routeId)).toEqual(['k-jobs', 'stock-out']);
    detach();
    runtime.dispose();
    expect(listeners.size).toBe(0);
    expect(l.counts().event).toBe(0);
  });
});
