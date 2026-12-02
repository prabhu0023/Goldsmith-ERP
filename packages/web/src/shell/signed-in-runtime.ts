import type { LiveClient, LiveTimers } from '@goldsmith/shared';
import { type ApiClient, createApiClient } from '../api/api-client';
import type { FetchFn } from '../api/http';
import type { RouteId } from '../nav';
import { type ErrorTarget, installErrorReporter } from '../observability/error-reporter';
import { readSampleRates, type SampleRates } from '../observability/sample-rates';
import { createTimingReporter, type TimingReporter } from '../observability/timing-reporter';
import { type ConnectionStore, createConnectionStore, type WindowLike } from '../query/connection';
import { connectLiveBridge } from '../query/live-bridge';
import { createQueryClient, type QueryClient } from '../query/query-client';
/** The parts of the one LiveClient the runtime uses. */
export type LiveHandle = Pick<LiveClient, 'status' | 'onStatus' | 'onEvent' | 'onRefetchAll' | 'stop'>;
export interface SignedInRuntime {
  api: ApiClient;
  queries: QueryClient;
  connection: ConnectionStore;
  /** Sampled live-event and screen-load timings (EP-37-S7, S8). */
  timing: TimingReporter;
  /** The open screen, named in client error reports (EP-37-S3). */
  setRoute(routeId: RouteId): void;
  /** Connects the one live client to the cache and the timing reporter; the returned function detaches it and stops the client. */
  attach(live: LiveHandle): () => void;
  /** Empties the cache and stops listening to the browser, error reports included (EP-08-S14 AC4, S15 AC4). */
  dispose(): void;
}
export interface SignedInRuntimeOptions {
  userId: string;
  /** Called for a 401, a `signed_out` live status and the person's own `user.access_changed`. */
  onSessionEnded: () => void;
  timers: LiveTimers;
  now?: () => number;
  fetchFn?: FetchFn;
  windowLike?: WindowLike | null;
  /** The screen error reports name until the first route is set (the landing route). */
  initialRoute?: RouteId;
  /** Where uncaught errors are heard (EP-37-S3); defaults to window, none outside a browser. */
  errorTarget?: ErrorTarget | null;
  /** Client timing sample rates; default from the build's VITE_*_SAMPLE_RATE. */
  sampleRates?: SampleRates;
}
/**
 * What one signed-in person owns (EP-08-S8 AC1, S15 AC4): one api client whose 401 ends the
 * session, one query cache, one connection state and, through `attach`, the bridge from the one
 * live client to them. Framework-free, so the session end is tested without a browser.
 */
export function createSignedInRuntime(options: SignedInRuntimeOptions): SignedInRuntime {
  const { userId, onSessionEnded, timers, now = Date.now, fetchFn, windowLike } = options;
  const api = createApiClient({ fetchFn, onSessionEnded });
  const queries = createQueryClient({ api, now, timers });
  const connection = createConnectionStore({ windowLike });
  const timing = createTimingReporter({
    api,
    rates: options.sampleRates ?? readSampleRates(),
    now,
    schedule: (fn) => void timers.setTimeout(fn, 0),
  });
  let route: RouteId = options.initialRoute ?? 'today';
  const errorTarget = options.errorTarget === undefined ? (typeof window === 'undefined' ? null : window) : options.errorTarget;
  const removeErrorReporter = errorTarget ? installErrorReporter({ api, currentRoute: () => route, target: errorTarget }) : () => {};
  return {
    api,
    queries,
    connection,
    timing,
    setRoute(next) {
      route = next;
    },
    attach(live) {
      const detach = connectLiveBridge({ live, queries, connection, me: { userId }, onSessionEnded, timers });
      const offTiming = live.onEvent((event, meta) => timing.liveEvent(event, meta));
      return () => {
        offTiming();
        detach();
        live.stop();
      };
    },
    dispose() {
      removeErrorReporter();
      queries.clear();
      connection.dispose();
    },
  };
}
