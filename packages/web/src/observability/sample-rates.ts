/**
 * The client timing sample rates (EP-37-S7, S8; answered: 10% of live-event arrivals, 25% of
 * screen loads), from the build's VITE_LIVE_TIMING_SAMPLE_RATE and VITE_SCREEN_TIMING_SAMPLE_RATE.
 * A value that is not a number keeps the default; any number is clamped to 0..1.
 */
export interface SampleRates {
  liveEvent: number;
  screenLoad: number;
}
export const DEFAULT_SAMPLE_RATES: SampleRates = { liveEvent: 0.1, screenLoad: 0.25 };
export function sampleRate(raw: string | undefined, fallback: number): number {
  const trimmed = raw?.trim();
  if (!trimmed) return fallback;
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(1, Math.max(0, n));
}
type Env = Record<string, string | undefined>;
export function readSampleRates(env: Env = import.meta.env as Env): SampleRates {
  return {
    liveEvent: sampleRate(env.VITE_LIVE_TIMING_SAMPLE_RATE, DEFAULT_SAMPLE_RATES.liveEvent),
    screenLoad: sampleRate(env.VITE_SCREEN_TIMING_SAMPLE_RATE, DEFAULT_SAMPLE_RATES.screenLoad),
  };
}
