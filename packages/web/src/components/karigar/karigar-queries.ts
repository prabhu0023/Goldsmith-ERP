import { gramsToUnits, type OperationResult } from '@goldsmith/shared';
import { defineAction } from '../../query/action-controller';
import { defineQuery } from '../../query/query-client';
import type { QueryRef } from '../../query/query-keys';
/** One job as its karigar sees it (EP-20-S1 allow-list). */
export type MyJob = OperationResult<'readMyJob'>['job'];
/** The karigar's open jobs and the count handed over this year (EP-20-S3). */
export const myBenchQuery = defineQuery({ op: 'readMyBench', input: {} });
export const myJobQuery = (jobId: string) => defineQuery({ op: 'readMyJob', input: { jobId } });
export const myProfileQuery = defineQuery({ op: 'readMyKarigarProfile', input: {} });
/** The signed-in karigar's own gold figure (no id: the server answers for the caller). */
export const myGoldQuery = defineQuery({ op: 'readGoldWithKarigar', input: {} });
/** A signed link to the reference image, off while the job has none. */
export const referenceImageQuery = (fileId: string | null) =>
  defineQuery({ op: 'readFileLinks', input: { files: [{ fileId: fileId ?? '-', size: 'display' }] }, enabled: fileId !== null });
/** The reads a karigar's step changes: the bench, the sheet, the job list and the gold with him. */
const KARIGAR_READS: readonly QueryRef[] = [{ op: 'readMyBench' }, { op: 'readMyJob' }, { op: 'listMyJobs' }, { op: 'readGoldWithKarigar' }];
export const acceptMyJob = defineAction({ op: 'acceptJob', affects: () => KARIGAR_READS });
export const startMyJob = defineAction({ op: 'startJob', affects: () => KARIGAR_READS });
export const markMyJobReady = defineAction({ op: 'markJobReady', affects: () => KARIGAR_READS });
export const handOverMyJob = defineAction({ op: 'handOver', affects: () => KARIGAR_READS });
/** Raising a problem stops the job (EP-20-S8): the sheet and the bench read it again. */
export const raiseMyProblem = defineAction({ op: 'raiseProblem', affects: () => KARIGAR_READS });
/** The typed bench note (EP-20-S10a); the desk reads it on its next read of the job. */
export const saveMyJobNote = defineAction({ op: 'updateJobNote', affects: () => [{ op: 'readMyJob' }, { op: 'readMyBench' }] });
/** Bench photos of a job, for a screen that lists them (the desk); refreshed after an upload. */
export const ATTACHMENT_READS: readonly QueryRef[] = [{ op: 'listAttachments' }];
/** The raise-a-problem button shows on a job that is not handed over or cancelled (EP-20-S8 AC5). */
export const canRaiseProblem = (job: Pick<MyJob, 'status' | 'cancelledAt'>): boolean => job.status !== 'handed_over' && job.cancelledAt === null;
/** "0.8%" for 80 basis points, "1.25%" for 125, "1%" for 100: integer arithmetic, no float. */
export function wastagePercent(bp: number): string {
  const whole = Math.trunc(bp / 100);
  const rest = String(Math.abs(bp % 100)).padStart(2, '0').replace(/0+$/, '');
  return `${whole}${rest ? `.${rest}` : ''}%`;
}
/** "across 2 jobs · 0.8% wastage allowed"; the allowance is left out when the profile is not known. */
export function goldAcrossLine(openJobs: number, wastageBp: number | null): string {
  const across = `across ${openJobs} job${openJobs === 1 ? '' : 's'}`;
  return wastageBp === null ? across : `${across} · ${wastagePercent(wastageBp)} wastage allowed`;
}
/** Beside the gold total (BR-20-7, user answer 9); a job's own tolerance shows on its sheet. */
export const GOLD_TOLERANCE_LINE = 'You may be off by 500 mg either way';
export const NO_GOLD = 'No gold with you right now.';
export const PICK_DELIVERY_DATE = 'Pick the date you will deliver by.';
/**
 * What "Accept this job" sends (EP-20-S4): the job, its version and the date typed, or the
 * sentence shown instead when no date is picked (AC3: nothing is sent).
 */
export function acceptRequest(
  job: Pick<MyJob, 'code' | 'version'>,
  date: string,
): { error: string } | { input: { jobId: string; version: number; confirmedDate: string } } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: PICK_DELIVERY_DATE };
  return { input: { jobId: job.code, version: job.version, confirmedDate: date } };
}
/** "± 500 mg" for "0.5000" g, by integer arithmetic on 0.0001 g units. */
export function toleranceLabel(toleranceG: string): string {
  const parsed = gramsToUnits(toleranceG);
  if (!parsed.ok) return `± ${toleranceG} g`;
  const tenths = parsed.units % 10;
  return `± ${Math.trunc(parsed.units / 10)}${tenths ? `.${tenths}` : ''} mg`;
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A shop date "2026-11-17" as "17 Nov", without a time zone in between. */
export function dayMonth(date: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(date);
  return m ? `${Number(m[2])} ${MONTHS[Number(m[1]) - 1]}` : date;
}
/** "2 pieces · 22K · Antique": the parts the job has. */
export function jobLine(job: Pick<MyJob, 'qty' | 'purity' | 'style'>): string {
  const parts = [job.qty === null ? null : `${job.qty} piece${job.qty === 1 ? '' : 's'}`, job.purity, job.style];
  return parts.filter((p): p is string => Boolean(p)).join(' · ');
}
