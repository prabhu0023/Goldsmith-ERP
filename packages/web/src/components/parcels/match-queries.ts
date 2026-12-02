import { mgText, type OperationResult } from '@goldsmith/shared';
import { defineAction } from '../../query/action-controller';
import { defineQuery } from '../../query/query-client';
import type { QueryRef } from '../../query/query-keys';
/** The server's verdict of one parcel (EP-23-S1, S2, S3). */
export type ParcelVerdict = OperationResult<'readParcelVerdict'>['verdict'];
/** "Is this like him?" (EP-23-S13). */
export type RecentGaps = OperationResult<'readKarigarRecentGaps'>;
/**
 * The verdict of one parcel, refetched on `tag.saved` and `parcel.stopped`. No `versionsOf`, as
 * with `parcelQuery`: a stop may arrive with the version the screen already holds.
 */
export const verdictQuery = (parcelId: string) => defineQuery({ op: 'readParcelVerdict', input: { parcelId }, enabled: parcelId !== '' });
/** The karigar's last six gaps; owner only, so a staff screen passes `enabled` false. */
export const recentGapsQuery = (parcelId: string, enabled = true) =>
  defineQuery({ op: 'readKarigarRecentGaps', input: { parcelId }, enabled: enabled && parcelId !== '' });
/** The reads a release or an owner clearance changes. */
const MATCH_READS: readonly QueryRef[] = [
  { op: 'readParcelVerdict' },
  { op: 'readParcel' },
  { op: 'listParcels' },
  { op: 'readRailBadges' },
  { op: 'readKarigarRecentGaps' },
];
export const releaseParcel = defineAction({ op: 'releaseParcel', affects: () => MATCH_READS });
export const ownerSendBack = defineAction({ op: 'ownerSendBack', affects: () => MATCH_READS });
export const ownerRecheckTag = defineAction({ op: 'ownerRecheckTag', affects: () => MATCH_READS });
export const ownerAcceptLoss = defineAction({ op: 'ownerAcceptLoss', affects: () => MATCH_READS });
/** A gap in units of 0.0001 g as the GAP column shows it: "0", "−138 mg", "+0.4 mg". */
export const signedMg = (units: number): string => (units === 0 ? '0' : `${units < 0 ? '−' : '+'}${mgText(Math.abs(units))}`);
/** Units of 0.0001 g as grams for the gauge, which draws in grams. */
export const unitsAsGrams = (units: number): number => units / 10_000;
/** A ceiling of 0.00005 g half-steps as grams for the gauge. */
export const halfStepsAsGrams = (halfSteps: number): number => (halfSteps * 5) / 100_000;
/** How many times the ceiling the worst gap is, rounded down; 0 without a ceiling. */
export const timesCeiling = (worstUnits: number, halfSteps: number): number => (halfSteps > 0 ? Math.floor((Math.abs(worstUnits) * 2) / halfSteps) : 0);
