/** Verdict fixtures for the match and clear screen tests (EP-23). Tests only. */
import type { ParcelVerdict } from './match-queries';
/** BATCH-2026-044 as `readParcelVerdict` answers it: 13 bench weighings, ceiling 0.00065 g. */
export function verdict044(over: Partial<ParcelVerdict> = {}): ParcelVerdict {
  return {
    verdict: 'exact',
    said: { grossG: '485.5000', stoneG: '38.2000', netG: '447.3000' },
    pieces: { grossG: '485.5000', stoneG: '38.2000', netG: '447.3000' },
    tagWeight: { weightG: '0.0000', text: '0 mg', entered: false },
    tags: { grossG: '485.5000', stoneG: '38.2000', netG: '447.3000' },
    gap: { grossG: '0.0000', stoneG: '0.0000', netG: '0.0000' },
    gapUnits: { gross: 0, stone: 0, net: 0 },
    worstG: '0.0000',
    worstMg: '0 mg',
    ceiling: { halfSteps: 13, ceilingG: '0.00065', line: '13 weighings × ½ × 0.0001 g = 0.00065 g', weighings: 13 },
    expected: 12,
    tagged: 12,
    checked: 12,
    status: 'open',
    resolution: null,
    recheckTagNo: null,
    openProblem: false,
    stoppedAt: null,
    releasedAt: null,
    releasedByName: null,
    jobId: 'MO-2026-118',
    karigar: { id: 'KG-03', name: 'Mahesh Soni' },
    version: 5,
    ...over,
  };
}
/** The 044 mismatch: 138 mg short on pure gold, stones agree, stopped. */
export const mismatch044 = (over: Partial<ParcelVerdict> = {}): ParcelVerdict =>
  verdict044({
    verdict: 'mismatch',
    pieces: { grossG: '485.3620', stoneG: '38.2000', netG: '447.1620' },
    tags: { grossG: '485.3620', stoneG: '38.2000', netG: '447.1620' },
    gap: { grossG: '-0.1380', stoneG: '0.0000', netG: '-0.1380' },
    gapUnits: { gross: -1380, stone: 0, net: -1380 },
    worstG: '0.1380',
    worstMg: '138 mg',
    status: 'stopped',
    stoppedAt: '2026-10-01T11:00:00.000Z',
    checked: 0,
    ...over,
  });
