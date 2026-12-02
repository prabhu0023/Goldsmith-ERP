import { describe, expect, it } from 'vitest';
import { fakeApi, flush, ok } from '../query/test-support';
import { createTimingReporter, deviceTypeOf, startScreenTiming } from './timing-reporter';
function setup(opts: { rolls?: number[]; width?: number } = {}) {
  const fake = fakeApi();
  fake.on('createClientTiming', () => ok({ ok: true }));
  const queued: Array<() => void> = [];
  const rolls = [...(opts.rolls ?? [])];
  let clock = Date.parse('2026-11-21T10:00:00.000Z');
  const width = opts.width ?? 1280;
  const reporter = createTimingReporter({
    api: fake.api,
    rates: { liveEvent: 0.1, screenLoad: 0.25 },
    random: () => rolls.shift() ?? 0.99,
    now: () => clock,
    schedule: (fn) => queued.push(fn),
    matches: (q) => width <= Number(/max-width: (\d+)px/.exec(q)?.[1]),
  });
  const runQueued = () => {
    for (const fn of queued.splice(0)) fn();
  };
  const tick = (ms: number) => {
    clock += ms;
  };
  return { fake, reporter, queued, runQueued, tick };
}
const event = { seq: 1043, name: 'Piece billed by one staff member' };
describe('timing reporter (EP-37-S7 AC2, S8 AC5)', () => {
  it('S7 AC2: a live event is reported only when sampled, and only after the current work', async () => {
    const s = setup({ rolls: [0.05, 0.5] });
    s.reporter.liveEvent(event, { catchUp: false });
    s.reporter.liveEvent({ ...event, seq: 1044 }, { catchUp: false });
    // Sampled out: 0.5 is not below 0.1. Sampled in, but nothing is sent yet.
    expect(s.queued).toHaveLength(1);
    expect(s.fake.calls).toHaveLength(0);
    s.tick(40);
    s.runQueued();
    await flush();
    expect(s.fake.callsOf('createClientTiming').map((c) => c.input)).toEqual([
      {
        timing: {
          type: 'live_event',
          eventName: 'Piece billed by one staff member',
          seq: 1043,
          receivedAt: '2026-11-21T10:00:00.000Z',
          sentAt: '2026-11-21T10:00:00.040Z',
          catchUp: false,
        },
      },
    ]);
  });
  it('S7 AC4: a catch-up arrival is reported with its flag', async () => {
    const s = setup({ rolls: [0] });
    s.reporter.liveEvent(event, { catchUp: true });
    s.runQueued();
    await flush();
    expect(s.fake.calls[0].input).toMatchObject({ timing: { catchUp: true } });
  });
  it('S8 AC5: a screen load is sampled at its own rate and sent deferred, with the device type', async () => {
    const s = setup({ rolls: [0.2, 0.3], width: 390 });
    s.reporter.screenLoad('stock-out', 1840.6);
    s.reporter.screenLoad('today', 900);
    expect(s.fake.calls).toHaveLength(0);
    s.runQueued();
    await flush();
    expect(s.fake.callsOf('createClientTiming').map((c) => c.input)).toEqual([
      { timing: { type: 'screen_load', routeId: 'stock-out', loadMs: 1841, deviceType: 'mobile' } },
    ]);
  });
  it('a failed report is dropped quietly', async () => {
    const s = setup({ rolls: [0] });
    s.fake.on('createClientTiming', () => {
      throw new Error('network down');
    });
    s.reporter.screenLoad('today', 100);
    s.runQueued();
    await flush();
    expect(s.fake.calls).toHaveLength(1);
  });
  it('device type: under 768 px mobile, under 1024 px tablet, else desktop', () => {
    const at = (width: number) => deviceTypeOf((q) => width <= Number(/max-width: (\d+)px/.exec(q)?.[1]));
    expect([at(767), at(768), at(1023), at(1024)]).toEqual(['mobile', 'tablet', 'tablet', 'desktop']);
  });
});
describe('screen timing (EP-37-S8 AC1, AC5)', () => {
  it('reports after the data is in and one frame has painted, from the route change', async () => {
    let idle!: () => void;
    const frames: Array<() => void> = [];
    const reports: Array<[string, number]> = [];
    let now = 1000;
    startScreenTiming({
      routeId: 'stock-out',
      start: 1000,
      whenIdle: () => new Promise<void>((r) => (idle = r)),
      frame: (fn) => frames.push(fn),
      now: () => now,
      report: (id, ms) => reports.push([id, ms]),
    });
    now = 1500;
    idle();
    await flush();
    expect(reports).toEqual([]);
    now = 1620;
    for (const fn of frames.splice(0)) fn();
    expect(reports).toEqual([['stock-out', 620]]);
  });
  it('a route left before it showed is not reported', async () => {
    const reports: unknown[] = [];
    const frames: Array<() => void> = [];
    const cancel = startScreenTiming({
      routeId: 'today',
      start: 0,
      whenIdle: () => Promise.resolve(),
      frame: (fn) => frames.push(fn),
      now: () => 50,
      report: (id, ms) => reports.push([id, ms]),
    });
    await flush();
    cancel();
    for (const fn of frames.splice(0)) fn();
    expect(reports).toEqual([]);
  });
});
