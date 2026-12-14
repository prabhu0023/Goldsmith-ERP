import { gramsToUnits, memoTotals, type OperationInput, type OperationResult, unitsToGrams } from '@goldsmith/shared';
import { defineAction } from '../../query/action-controller';
import { defineQuery } from '../../query/query-client';
/**
 * The reads and actions of the On approval screens. A memo is jewellery sent to an existing
 * customer to look at, then sold or returned. Weights stay the server's four-decimal gram strings;
 * the totals strip is an integer sum of units (never a float). No money anywhere.
 */
export const APPROVAL_PAGE_SIZE = 25;
export type ApprovalChip = 'open' | 'closed';
/** The listApprovals input for the Open / Closed chip. */
export const approvalListInput = (chip: ApprovalChip): Omit<OperationInput<'listApprovals'>, 'cursor'> => ({
  status: chip,
  pageSize: APPROVAL_PAGE_SIZE,
});
/** One memo with its lines; an empty code reads nothing. */
export const approvalQuery = (approvalId: string) =>
  defineQuery({ op: 'readApproval', input: { approvalId }, enabled: approvalId !== '' });
export type ApprovalRow = OperationResult<'listApprovals'>['items'][number];
export type ApprovalRecord = OperationResult<'readApproval'>['approval'];
export type ApprovalLine = ApprovalRecord['lines'][number];
/** Every read a memo change touches: the memo lists, the stock, the badges, the owner queue and the leads. */
const memoReads = () =>
  [
    { op: 'listApprovals' },
    { op: 'readApproval' },
    { op: 'readPiece' },
    { op: 'listPieces' },
    { op: 'readStockTotals' },
    { op: 'readShowcaseFigures' },
    { op: 'readRailBadges' },
    { op: 'readOwnerQueue' },
    { op: 'listLeads' },
    { op: 'readLeadRouting' },
  ] as const;
export const createApprovalAction = defineAction({ op: 'createApproval', affects: memoReads });
export const returnApprovalPieceAction = defineAction({ op: 'returnApprovalPiece', affects: memoReads });
export const ownerDecideApprovalReturnAction = defineAction({ op: 'ownerDecideApprovalReturn', affects: memoReads });
/** The sentence under the scan field for a piece that is on a memo already. */
export const onApprovalLine = (tagNo: string): string => `${tagNo} is already on approval.`;
export interface StripPiece {
  grossG: string;
  stoneG: string;
}
/** The one-row totals strip: pieces, gross, stone and net, by integer units; null when a weight is not a weight. */
export function memoStrip(pieces: readonly StripPiece[]): { count: number; grossG: string; stoneG: string; netG: string } | null {
  const lines = [];
  for (const p of pieces) {
    const gross = gramsToUnits(p.grossG);
    const stone = gramsToUnits(p.stoneG);
    if (!gross.ok || !stone.ok) return null;
    lines.push({ grossUnits: gross.units, stoneUnits: stone.units });
  }
  const t = memoTotals(lines);
  return { count: pieces.length, grossG: unitsToGrams(t.grossUnits), stoneG: unitsToGrams(t.stoneUnits), netG: unitsToGrams(t.netUnits) };
}
/** "TAG-1,TAG-2" for the stock-out route param. */
export const tagsToParam = (tags: readonly string[]): string => tags.join(',');
/** The signed gap of a held weighing as words, in four-decimal grams: "0.0500 g less than the tag". */
export function gapWords(gapG: string): string {
  const negative = gapG.trim().startsWith('-');
  const abs = negative ? gapG.trim().slice(1) : gapG.trim();
  return `${abs} g ${negative ? 'less' : 'more'} than the tag`;
}
