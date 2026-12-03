import { formatShopTime, type OperationResult, type ProblemTargetKind } from '@goldsmith/shared';
import { defineAction } from '../../query/action-controller';
import { defineQuery } from '../../query/query-client';
import type { QueryRef } from '../../query/query-keys';
/** One open problem as the banners and the owner's cards show it (EP-24-S8). */
export type ProblemView = OperationResult<'readProblemsOn'>['problems'][number];
/** The open problems on one parcel, job or piece, oldest first (the banners). */
export const problemsOnQuery = (targetKind: ProblemTargetKind, targetId: string) =>
  defineQuery({ op: 'readProblemsOn', input: { targetKind, targetId }, enabled: targetId !== '' });
/** The open problems the caller may see, oldest first, page by page (the owner's cards). */
export const OPEN_PROBLEMS_PAGED = { op: 'listOpenProblems', input: {} } as const;
/** The reads a raise changes: the problem lists, the stopped parcel or piece, and the badges. */
const RAISE_READS: readonly QueryRef[] = [
  { op: 'readProblemsOn' },
  { op: 'listOpenProblems' },
  { op: 'readParcel' },
  { op: 'readParcelVerdict' },
  { op: 'listParcels' },
  { op: 'readPiece' },
  { op: 'listPieces' },
  { op: 'readStockTotals' },
  { op: 'readRailBadges' },
];
/** A clear also starts a karigar's job again, so his sheet and bench read it again. */
const CLEAR_READS: readonly QueryRef[] = [...RAISE_READS, { op: 'readMyJob' }, { op: 'readMyBench' }, { op: 'readOwnerQueue' }];
export const raiseProblemAction = defineAction({ op: 'raiseProblem', affects: () => RAISE_READS });
export const clearProblemAction = defineAction({ op: 'clearProblem', affects: () => CLEAR_READS });
/** "08:40": the shop's wall clock (Asia/Kolkata) of a UTC time. */
export const shopHhmm = (iso: string): string => formatShopTime(Date.parse(iso)).slice(11, 16);
/** "Staff" for 'staff': the role as the banner names it. */
export const roleWord = (role: ProblemView['raisedByRole']): string | null => (role ? role[0].toUpperCase() + role.slice(1) : null);
