import { LIVE_SILENCE_MS, type LiveStreamHandlers, type LiveTimers } from '@goldsmith/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browserStreamSource, liveStreamUrl } from './browser-stream';

/** A stand-in EventSource: records listeners and lets a test fire frames. */
function fakeEventSource() {
  const listeners = new Map<string, Array<(e: MessageEvent<string>) => void>>();
  const es = {
    url: '',
    closed: false,
    onopen: null as null | (() => void),
    onerror: null as null | (() => void),
    addEventListener(type: string, fn: (e: MessageEvent<string>) => void) {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
    close() {
      es.closed = true;
    },
    fire(type: string, data: string) {
      for (const fn of listeners.get(type) ?? []) fn({ data } as MessageEvent<string>);
    },
  };
  return es;
}

const timers: LiveTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
};

function openStream(since: number | null = null) {
  const es = fakeEventSource();
  const source = browserStreamSource(
    (url) => {
      es.url = url;
      return es as unknown as EventSource;
    },
    { timers },
  );
  const h = { onOpen: vi.fn(), onMessage: vi.fn(), onError: vi.fn() };
  const stream = source.open(since, h as unknown as LiveStreamHandlers);
  return { es, h, stream };
}

const eventMessage = JSON.stringify({
  type: 'event',
  seq: 1,
  name: 'user.list_changed',
  channel: 'role:owner',
  payload: {},
  at: '2026-11-28T10:00:00.000Z',
});

describe('browser stream silence watchdog (EP-08-S10)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('EP-08-S10 AC1 a stream silent for 5 s after it opened is closed and reported as dropped', () => {
    const { es, h } = openStream();
    es.onopen?.();
    expect(h.onOpen).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(LIVE_SILENCE_MS - 1);
    expect(h.onError).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(h.onError).toHaveBeenCalledOnce();
    expect(h.onError).toHaveBeenCalledWith('dropped');
    expect(es.closed).toBe(true);
  });

  it('EP-08-S10 AC1 a ping every 2 s keeps the stream alive and never reaches onMessage', () => {
    const { es, h } = openStream();
    es.onopen?.();
    for (let t = 0; t < 20_000; t += 2_000) {
      vi.advanceTimersByTime(2_000);
      es.fire('ping', '{}');
    }
    expect(h.onError).not.toHaveBeenCalled();
    expect(h.onMessage).not.toHaveBeenCalled();
    expect(es.closed).toBe(false);
  });

  it('EP-08-S10 AC1 a protocol message resets the watchdog', () => {
    const { es, h } = openStream();
    es.onopen?.();
    vi.advanceTimersByTime(4_000);
    es.fire('event', eventMessage);
    vi.advanceTimersByTime(4_000);
    expect(h.onError).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(h.onError).toHaveBeenCalledWith('dropped');
  });

  it('EP-08-S10 AC1 no watchdog runs before the stream opens, so an early error is still refused', () => {
    const { es, h } = openStream();
    vi.advanceTimersByTime(10_000);
    expect(h.onError).not.toHaveBeenCalled();
    es.onerror?.();
    expect(h.onError).toHaveBeenCalledOnce();
    expect(h.onError).toHaveBeenCalledWith('refused');
  });

  it('EP-08-S10 AC1 after close() nothing more is reported', () => {
    const { es, h, stream } = openStream();
    es.onopen?.();
    stream.close();
    vi.advanceTimersByTime(10_000);
    expect(h.onError).not.toHaveBeenCalled();
    es.fire('ping', '{}');
    vi.advanceTimersByTime(10_000);
    expect(h.onError).not.toHaveBeenCalled();
  });

  it('EP-08-S10 AC1 after an error the watchdog does not report a second time', () => {
    const { es, h } = openStream();
    es.onopen?.();
    es.onerror?.();
    expect(h.onError).toHaveBeenCalledWith('dropped');
    vi.advanceTimersByTime(10_000);
    expect(h.onError).toHaveBeenCalledOnce();
  });

  it('opens the stream after `since`', () => {
    expect(liveStreamUrl(null)).toBe('/api/live');
    expect(liveStreamUrl(7)).toBe('/api/live?since=7');
    expect(openStream(7).es.url).toBe('/api/live?since=7');
  });
});
