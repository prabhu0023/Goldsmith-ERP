import { ESTIMATE_MESSAGES, ESTIMATE_STATUS_WORDS, type EstimateStatus, type OperationInput, type OperationResult } from '@goldsmith/shared';
import { defineAction } from '../../query/action-controller';
import { defineQuery } from '../../query/query-client';
/**
 * The reads and actions of the Estimates screens. An estimate is a touch-priced sheet for an
 * existing customer; every figure on it was fixed when it was made, so the screens only show what the
 * server wrote. Weights are four-decimal gram texts, touch is a points text, money is a plain
 * two-decimal text. None of it is computed here.
 */
export const ESTIMATE_PAGE_SIZE = 25;
export type EstimateChip = EstimateStatus;
export const ESTIMATE_CHIPS: { id: EstimateChip; label: string }[] = [
  { id: 'pending', label: 'Pending' },
  { id: 'approved', label: 'Approved' },
  { id: 'sold', label: 'Sold' },
];
/** The listEstimates input for the Pending / Approved / Sold chip. */
export const estimateListInput = (chip: EstimateChip): Omit<OperationInput<'listEstimates'>, 'cursor'> => ({
  status: chip,
  pageSize: ESTIMATE_PAGE_SIZE,
});
/** The approved estimates the finance sale picks from. */
export const approvedEstimatesQuery = defineQuery({ op: 'listEstimates', input: estimateListInput('approved') });
/** One estimate sheet; an empty code reads nothing. */
export const estimateQuery = (estimateId: string) => defineQuery({ op: 'readEstimate', input: { estimateId }, enabled: estimateId !== '' });
export type EstimateRow = OperationResult<'listEstimates'>['items'][number];
export type EstimateRecord = OperationResult<'readEstimate'>['estimate'];
export type EstimateLine = EstimateRecord['lines'][number];
/** The reads an estimate change touches. */
const estimateReads = () => [{ op: 'listEstimates' }, { op: 'readEstimate' }] as const;
export const createEstimateAction = defineAction({ op: 'createEstimate', affects: estimateReads });
export const approveEstimateAction = defineAction({ op: 'approveEstimate', affects: estimateReads });
/** The status words of an estimate as the shop says them. */
export const statusWords = (status: EstimateStatus): string => ESTIMATE_STATUS_WORDS[status];
/** The sentence beside the approve button of the person who made the estimate. */
export const OWN_ESTIMATE_LINE = 'Someone else has to approve this estimate.';
/** The flag on a line whose customer has no add-on figure for the piece's category. */
export const NO_ADD_ON_LINE = 'no add-on set';
/**
 * Whether the Approve button shows: a pending estimate and a person other than its maker. The
 * record names its maker, not an id, so the names are compared; the server refuses the maker
 * either way.
 */
export const mayApprove = (estimate: Pick<EstimateRecord, 'status' | 'createdByName'>, userName: string): boolean =>
  estimate.status === 'pending' && estimate.createdByName !== userName;
/** Whether the person made the estimate and it still waits for approval. */
export const isOwnPending = (estimate: Pick<EstimateRecord, 'status' | 'createdByName'>, userName: string): boolean =>
  estimate.status === 'pending' && estimate.createdByName === userName;
/** "Pearl 0.5000 g, Ruby 0.2000 g"; a dash when the piece has no stone type. */
export const stoneWords = (stones: EstimateLine['stones']): string => (stones.length === 0 ? '–' : stones.map((s) => `${s.type} ${s.weightG} g`).join(', '));
/** "HM pcs 2 x 25": the hallmark pieces of the sheet and the charge per piece. */
export const hallmarkWords = (pieces: number): string => `HM pcs ${pieces} x 25`;
/** What stops the form from saving, else null. */
export const missingForEstimate = (hasCustomer: boolean, pieceCount: number): string | null =>
  !hasCustomer ? ESTIMATE_MESSAGES.pickCustomer : pieceCount === 0 ? ESTIMATE_MESSAGES.noPieces : null;
