import { describe, expect, it } from 'vitest';
import { DEFAULT_SAMPLE_RATES, readSampleRates } from './sample-rates';
describe('client timing sample rates (EP-37-S7, S8)', () => {
  it('defaults to 10% of live events and 25% of screen loads', () => {
    expect(DEFAULT_SAMPLE_RATES).toEqual({ liveEvent: 0.1, screenLoad: 0.25 });
    expect(readSampleRates({})).toEqual(DEFAULT_SAMPLE_RATES);
    expect(readSampleRates({ VITE_LIVE_TIMING_SAMPLE_RATE: ' ', VITE_SCREEN_TIMING_SAMPLE_RATE: 'often' })).toEqual(DEFAULT_SAMPLE_RATES);
  });
  it('reads the Vite variables and clamps them to 0..1', () => {
    expect(readSampleRates({ VITE_LIVE_TIMING_SAMPLE_RATE: '0.5', VITE_SCREEN_TIMING_SAMPLE_RATE: '1' })).toEqual({ liveEvent: 0.5, screenLoad: 1 });
    expect(readSampleRates({ VITE_LIVE_TIMING_SAMPLE_RATE: '3', VITE_SCREEN_TIMING_SAMPLE_RATE: '-0.2' })).toEqual({ liveEvent: 1, screenLoad: 0 });
  });
});
