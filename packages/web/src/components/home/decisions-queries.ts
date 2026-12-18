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
/** Stock-outs (sales), newest first: one page, for the pieces sold this week. */
export const salesQuery = defineQuery({ op: 'listStockOuts', input: { pageSize: 200 } });
/** The worked leads, one page: the opened ones are waiting for a reply. */
export const openLeadsQuery = defineQuery({ op: 'listLeads', input: { tab: 'worked', pageSize: 200 } });
/** The leads past their reply time. */
export const lateLeadsQuery = defineQuery({ op: 'readLateLeads', input: {} });
/** The lead entries of the owner's audit trail between two shop dates (inclusive), newest first: lost and sold or sent leads. */
export const leadsWeekQuery = (from: string, to: string) => defineQuery({ op: 'listAuditEntries', input: { group: 'leads', from, to, pageSize: 200 } });
