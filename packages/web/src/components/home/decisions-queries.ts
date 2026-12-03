import type { OperationResult } from '@goldsmith/shared';
import { defineQuery } from '../../query/query-client';
/** The owner's Decisions home (EP-32): the five reads, all owner only. */
export type OwnerQueue = OperationResult<'readOwnerQueue'>;
export type OwnerQueueCard = OwnerQueue['cards'][number];
export type WentThrough = OperationResult<'readWentThroughToday'>;
export type GoldLocations = OperationResult<'readGoldLocations'>;
export type KarigarsWorstFirst = OperationResult<'listKarigarsWorstFirst'>;
export type AgeingAlert = NonNullable<OperationResult<'readAgeingAlert'>['alert']>;
/** The cards waiting on the owner, in the server's order, with the counts (EP-32-S1). */
export const ownerQueueQuery = defineQuery({ op: 'readOwnerQueue', input: {} });
/** What went through without the owner today (EP-32-S7). */
export const wentThroughQuery = defineQuery({ op: 'readWentThroughToday', input: {} });
/** Where the gold is right now (EP-32-S9). */
export const goldLocationsQuery = defineQuery({ op: 'readGoldLocations', input: {} });
/** The karigars over their allowance, worst first (EP-32-S10). */
export const karigarsWorstFirstQuery = defineQuery({ op: 'listKarigarsWorstFirst', input: {} });
/** The gold sitting too long, or no alert (EP-32-S11). */
export const ageingAlertQuery = defineQuery({ op: 'readAgeingAlert', input: {} });
