/**
 * Client timings (EP-37-S7, S8): a sampled share of live-event arrivals and screen loads becomes
 * one createClientTiming call each. Every report is sent after the current work, deferred with
 * setTimeout(0) and fire-and-forget, so it never delays the screen (S7 AC2, S8 AC5).
 *
 * - A live event reports its catalogue name and seq, the device clock when it arrived and when the
 *   report was sent (the server corrects for clock skew with these), and whether it was a catch-up
 *   replay. No event content is sent.
 * - A screen load reports the route, the load time and the device type from the viewport width
 *   (under 768 px mobile, under 1024 px tablet, else desktop).
 */
import type { ClientDeviceType, ClientRouteId, LiveEnvelope, LiveEventMeta, OperationInput } from '@goldsmith/shared';
import type { ApiClient } from '../api/api-client';
import type { SampleRates } from './sample-rates';
const MAX_LOAD_MS = 600_000;
export interface TimingReporter {
  liveEvent(envelope: Pick<LiveEnvelope, 'name' | 'seq'>, meta: LiveEventMeta): void;
  screenLoad(routeId: ClientRouteId, loadMs: number): void;
}
export interface TimingReporterOptions {
  api: Pick<ApiClient, 'call'>;
  rates: SampleRates;
  /** 0 <= x < 1; a report is sent when it is below the rate. */
  random?: () => number;
  /** The device clock in ms since the epoch. */
  now?: () => number;
  /** Runs `fn` after the current work (setTimeout 0). */
  schedule?: (fn: () => void) => void;
  /** Whether a media query matches (window.matchMedia). */
  matches?: (query: string) => boolean;
}
const defaultMatches = (query: string): boolean =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
export function deviceTypeOf(matches: (query: string) => boolean): ClientDeviceType {
  if (matches('(max-width: 767px)')) return 'mobile';
  if (matches('(max-width: 1023px)')) return 'tablet';
  return 'desktop';
}
export function createTimingReporter(options: TimingReporterOptions): TimingReporter {
  const { api, rates } = options;
  const random = options.random ?? Math.random;
  const now = options.now ?? Date.now;
  const schedule = options.schedule ?? ((fn: () => void) => void setTimeout(fn, 0));
  const matches = options.matches ?? defaultMatches;
  const send = (input: OperationInput<'createClientTiming'>) => {
    void api.call('createClientTiming', input).catch(() => {});
  };
  return {
    liveEvent(envelope, meta) {
      if (!(random() < rates.liveEvent)) return;
      const receivedAt = new Date(now()).toISOString();
      const { name, seq } = envelope;
      const { catchUp } = meta;
      schedule(() => send({ timing: { type: 'live_event', eventName: name, seq, receivedAt, sentAt: new Date(now()).toISOString(), catchUp } }));
    },
    screenLoad(routeId, loadMs) {
      if (!(random() < rates.screenLoad)) return;
      const ms = Math.min(MAX_LOAD_MS, Math.max(0, Math.round(loadMs)));
      schedule(() => send({ timing: { type: 'screen_load', routeId, loadMs: ms, deviceType: deviceTypeOf(matches) } }));
    },
  };
}
export interface ScreenTimingOptions {
  routeId: ClientRouteId;
  /** performance.now() when the route changed (0 for a first screen restored on page load, see screen-start). */
  start: number;
  /** The query cache's whenIdle: the screen's data has come in. */
  whenIdle: () => Promise<void>;
  /** One animation frame (requestAnimationFrame): the screen has been painted. */
  frame: (fn: () => void) => void;
  now: () => number;
  report: TimingReporter['screenLoad'];
}
/** Report a screen's load time once its data is in and it has been painted; the returned function cancels. */
export function startScreenTiming({ routeId, start, whenIdle, frame, now, report }: ScreenTimingOptions): () => void {
  let cancelled = false;
  void whenIdle().then(() => {
    if (cancelled) return;
    frame(() => {
      if (!cancelled) report(routeId, now() - start);
    });
  });
  return () => {
    cancelled = true;
  };
}
