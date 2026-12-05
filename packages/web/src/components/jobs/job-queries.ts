import type { OperationResult } from '@goldsmith/shared';
import { defineAction } from '../../query/action-controller';
import { defineQuery } from '../../query/query-client';
import type { QueryRef } from '../../query/query-keys';
/** One job as the desk reads it. */
export type DeskJob = OperationResult<'readJob'>['job'];
/** One card of the tracker. */
export type TrackerCard = OperationResult<'readJobTracker'>['overdue'][number];
export type OverdueJob = OperationResult<'readOverdueJobs'>['jobs'][number];
export type ReorderDraft = OperationResult<'readReorderDraft'>['draft'];
export const jobQuery = (jobId: string) => defineQuery({ op: 'readJob', input: { jobId } });
/**
 * The gold hint under "Pure gold issued to …" (EP-19-S4). Off until a karigar, a whole number of
 * pieces and a valid weight are given; the hint is never copied into the issued figure.
 */
export const suggestedGoldQuery = (input: { karigarId: string; qty: number; targetGrossG: string } | null) =>
  defineQuery({ op: 'readSuggestedGold', input: input ?? { karigarId: '', qty: 1, targetGrossG: '0' }, enabled: input !== null });
/** The tracker lanes, for every karigar or for one. */
export const jobTrackerQuery = (karigarId?: string) => defineQuery({ op: 'readJobTracker', input: karigarId ? { karigarId } : {} });
export const overdueJobsQuery = defineQuery({ op: 'readOverdueJobs', input: {} });
export const reorderDraftQuery = (designId: string) => defineQuery({ op: 'readReorderDraft', input: { designId } });
/** The reads a job move changes. */
const JOB_READS: readonly QueryRef[] = [{ op: 'readJob' }, { op: 'readJobTracker' }, { op: 'readOverdueJobs' }];
/** The reads that show gold: a send issues gold, a cancel returns it. */
const GOLD_READS: readonly QueryRef[] = [
  { op: 'readPoolBalance' },
  { op: 'listPoolEntries' },
  { op: 'readCustodySummary' },
  { op: 'readGoldWithKarigar' },
  { op: 'listKarigars' },
  { op: 'readKarigarScorecard' },
];
export const createOrderCopyAndJob = defineAction({
  op: 'createOrderCopyAndJob',
  // A send from a lead line (EP-30-S5) also routes the line and may convert the lead.
  affects: () => [
    { op: 'readJobTracker' },
    { op: 'readOverdueJobs' },
    ...GOLD_READS,
    { op: 'readLeadRouting' },
    { op: 'readLead' },
    { op: 'listLeads' },
    { op: 'readRailBadges' },
  ],
});
export const acceptJob = defineAction({ op: 'acceptJob', affects: () => JOB_READS });
export const startJob = defineAction({ op: 'startJob', affects: () => JOB_READS });
export const markJobReady = defineAction({ op: 'markJobReady', affects: () => JOB_READS });
/** Staff or the owner hand a ready job over for the karigar (decision 3b, EP-20 user answer 3). */
export const handOverJob = defineAction({ op: 'handOver', affects: () => JOB_READS });
export const cancelJob = defineAction({ op: 'cancelJob', affects: () => [...JOB_READS, ...GOLD_READS] });
/** "1 day", "3 days". */
export const days = (n: number): string => `${n} ${n === 1 ? 'day' : 'days'}`;
/** "0.7" for 70 basis points: the allowance as a percent without trailing zeros. */
export const bpPercent = (bp: number): string => {
  const whole = Math.trunc(bp / 100);
  const rest = String(Math.abs(bp % 100)).padStart(2, '0').replace(/0+$/, '');
  return rest ? `${whole}.${rest}` : String(whole);
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A shop date "2026-11-17" as "17 Nov 2026", without a time zone in between. */
export function shopDateLabel(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : date;
}
