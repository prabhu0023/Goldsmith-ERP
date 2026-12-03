/**
 * Edit proposals as the server answers them (EP-25), for the web tests: ED-102 (Rajesh, TAG-8841
 * gross 48.6500 → 48.6100 g) and ED-101 (Deepak, TAG-9012 stone count 4 → 5). Tests only.
 */
import type { EditProposalItem } from '@goldsmith/shared';
export const ed102 = (over: Partial<EditProposalItem> = {}): EditProposalItem => ({
  editId: 'ED-102',
  version: 1,
  status: 'proposed',
  tagNo: 'TAG-8841',
  pieceName: 'Antique Kundan Choker',
  pieceStatus: 'in_stock',
  field: 'grossG',
  from: '48.6500',
  to: '48.6100',
  deltaG: '-0.0400',
  netBeforeG: '41.5900',
  netAfterG: '41.5500',
  proposedBy: { name: 'Rajesh Verma' },
  reason: 'Re-weighed on the calibrated balance this morning, reads 40 mg lighter than the tag.',
  proposedAt: '2026-10-01T18:38:00.000Z',
  decidedBy: null,
  decidedAt: null,
  voidReason: null,
  refuseReason: null,
  token: null,
  ...over,
});
export const ed101 = (over: Partial<EditProposalItem> = {}): EditProposalItem => ({
  ...ed102(),
  editId: 'ED-101',
  tagNo: 'TAG-9012',
  pieceName: 'Temple Coin Necklace',
  field: 'stoneCount',
  from: '4',
  to: '5',
  deltaG: null,
  netBeforeG: null,
  netAfterG: null,
  proposedBy: { name: 'Deepak Rao' },
  reason: 'Counted the stones again: there are five.',
  proposedAt: '2026-10-01T18:30:00.000Z',
  ...over,
});
/** ED-102 applied by Sanjay Seth at 11:30 IST on 1 Oct 2026. */
export const ed102Applied = (over: Partial<EditProposalItem> = {}): EditProposalItem =>
  ed102({ status: 'applied', version: 3, decidedBy: { name: 'Sanjay Seth' }, decidedAt: '2026-10-01T06:00:00.000Z', ...over });
/** A listPieceEditHistory answer. */
export const historyPage = (items: EditProposalItem[], open: { editId: string; field: EditProposalItem['field']; proposedBy: { name: string }; status: 'proposed' | 'token_sent' } | null = null) => ({
  ok: true as const,
  items,
  nextCursor: null,
  pageSize: 50,
  open,
});
