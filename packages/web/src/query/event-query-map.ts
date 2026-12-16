/**
 * Which cached reads a live event affects (EP-08-S8, S9, S15 AC5; epic section 11). An event
 * carries ids and versions only, never a value, so the client refetches the reads named here
 * (BR-08-5). `EVENT_QUERIES` is typed over `LiveTopic`: adding a topic to LIVE_CATALOGUE fails
 * the typecheck until the new event is mapped.
 *
 * Names of reads that screens of later epics will own are listed in PLANNED_READS. A planned name
 * matches nothing until a screen caches a read under it, so the mapping is ready the day it does.
 */
import type { LiveEnvelope, LiveTopic, OperationName } from '@goldsmith/shared';
import { LIVE_CATALOGUE } from '@goldsmith/shared';
import type { QueryRef } from './query-keys';

/** Reads that exist in the contract today. */
export const REAL_READS = [
  'readRailBadges',
  'listUsers',
  'readPiece',
  'readMyJob',
  'listMyJobs',
  'readMyBench',
  'listKarigars',
  'listKarigarPicker',
  'readKarigarScorecard',
  'readMyKarigarProfile',
  'readPoolBalance',
  'listPoolEntries',
  'readCustodySummary',
  'readGoldWithKarigar',
  'listAttachments',
  'listMyNotifications',
  'readJob',
  'readJobTracker',
  'readOverdueJobs',
  'readJobSettlement',
  'readSettings',
  'listSettingChanges',
  'listParcels',
  'readParcel',
  'readParcelVerdict',
  'readKarigarRecentGaps',
  'listPieces',
  'readStockTotals',
  'listSoldOutDesigns',
  'listWishesQueue',
  'listLeads',
  'readLead',
  'readLeadRouting',
  'listLeadLineMatches',
  'readLateLeads',
  'listEditProposals',
  'readEditProposal',
  'listPieceEditHistory',
  'listStockOuts',
  'readStockOut',
  'readStockOutToday',
  'listSets',
  'readSet',
  'listOpenProblems',
  'readProblemsOn',
  'readOwnerQueue',
  'readWentThroughToday',
  'readGoldLocations',
  'listKarigarsWorstFirst',
  'readAgeingAlert',
  'readScrapRequest',
  'listPendingScrapRequests',
  'listAgedPieces',
  'readTodayCards',
  'readShowcaseFigures',
  'listWishesDueToday',
  'findPieceByTerm',
  'readBroadcastDraft',
  'readBroadcastPreview',
  'listShareablePieces',
  'readShowcaseDraft',
  'listApprovals',
  'readApproval',
] as const satisfies readonly OperationName[];

/**
 * Reads the epic names that have no contract operation yet; the epic that adds each is in the
 * comment. Rename here if the operation gets another name.
 */
export const PLANNED_READS = [
  'listSuggestions', // EP-31
] as const;

export type ReadName = (typeof REAL_READS)[number] | (typeof PLANNED_READS)[number];

/** A ref matching every cached entry of each read. */
export const QUERY_REFS = Object.fromEntries([...REAL_READS, ...PLANNED_READS].map((op) => [op, { op }])) as {
  [K in ReadName]: { op: K };
};

const R = QUERY_REFS;
/** The piece an event is about, for an open piece drawer. */
const thePiece = (e: LiveEnvelope): QueryRef => ({ op: 'readPiece', input: { tagNo: e.entityId } });

/** A scrap request or its decline (EP-27-S10): the piece, the stock reads, the scrap reads and the badges. */
const scrapMove = (e: LiveEnvelope): QueryRef[] => [
  thePiece(e),
  R.listSets,
  R.readSet,
  R.listPieces,
  R.readStockTotals,
  R.listSoldOutDesigns,
  R.readOwnerQueue,
  R.readScrapRequest,
  R.listPendingScrapRequests,
  R.listAgedPieces,
  R.readLeadRouting,
  R.listLeadLineMatches,
  R.readShowcaseFigures,
  R.readRailBadges,
];
export interface EventMe {
  userId: string;
}

export const EVENT_QUERIES: Record<LiveTopic, (e: LiveEnvelope, me: EventMe) => QueryRef[]> = {
  'piece.billed': (e) => [
    thePiece(e),
    R.listSets,
    R.readSet,
    R.listPieces,
    R.readStockTotals,
    R.listSoldOutDesigns,
    R.readTodayCards,
    R.readShowcaseFigures,
    R.listStockOuts,
    R.readStockOut,
    R.readStockOutToday,
    R.listSuggestions,
    R.listEditProposals,
    R.readEditProposal,
    R.listPieceEditHistory,
    R.readOwnerQueue,
    R.readWentThroughToday,
    R.readGoldLocations,
    R.readAgeingAlert,
    R.readLeadRouting,
    R.listLeadLineMatches,
    R.readBroadcastDraft,
    R.readBroadcastPreview,
    R.readShowcaseDraft,
    R.listShareablePieces,
    R.listApprovals,
    R.readApproval,
    R.readRailBadges,
  ],
  // A stopped parcel's pieces count under With QC (EP-22-S8 AC5). A raised stop (EP-24-S11) adds
  // a problem to the parcel's banner and the owner's cards.
  'parcel.stopped': () => [
    R.readParcel,
    R.readParcelVerdict,
    R.listParcels,
    R.listPieces,
    R.readProblemsOn,
    R.listOpenProblems,
    R.readOwnerQueue,
    R.readTodayCards,
    R.readShowcaseFigures,
    R.readRailBadges,
  ],
  // EP-25: a proposal, token, refusal or void changes the owner's queue, the proposal and the piece's edit history.
  'edit.proposed': () => [R.listEditProposals, R.readEditProposal, R.listPieceEditHistory, R.readOwnerQueue, R.readPiece, R.readRailBadges],
  'edit.applied': (e) => [
    thePiece(e),
    R.listPieces,
    R.readStockTotals,
    R.listEditProposals,
    R.readEditProposal,
    R.listPieceEditHistory,
    R.readOwnerQueue,
    R.readGoldLocations,
    R.readAgeingAlert,
    R.listLeadLineMatches,
    R.readShowcaseFigures,
    R.readRailBadges,
  ],
  'lead.alert': () => [R.listLeads, R.readLead, R.readLeadRouting, R.readLateLeads, R.readTodayCards, R.readOwnerQueue, R.readRailBadges],
  'karigar_job.status_changed': () => [
    R.readJob,
    R.readJobTracker,
    R.readOverdueJobs,
    R.readJobSettlement,
    R.readMyBench,
    R.listMyJobs,
    R.readMyJob,
    R.readGoldWithKarigar,
    R.listAttachments,
    R.readOwnerQueue,
    R.readGoldLocations,
    R.listKarigarsWorstFirst,
    R.listKarigars,
    R.readKarigarScorecard,
    R.readKarigarRecentGaps,
    // EP-24-S11, S12: a job stopped or started again by a problem.
    R.readProblemsOn,
    R.listOpenProblems,
    // EP-30-S5, S8: a make line shows its job's status.
    R.readLeadRouting,
    R.readTodayCards,
    R.readRailBadges,
  ],
  'parcel.handed_over': () => [R.listParcels, R.readParcel, R.readParcelVerdict, R.readTodayCards, R.readRailBadges],
  // A saved tag changes the untagged count on the parcel's card and the held-back count (EP-31-S11 AC3).
  'tag.saved': () => [R.readParcel, R.readParcelVerdict, R.readTodayCards, R.readShowcaseFigures],
  'metal_pool.changed': () => [R.readPoolBalance, R.listPoolEntries, R.readCustodySummary, R.readGoldWithKarigar, R.listKarigars, R.readKarigarScorecard, R.readGoldLocations, R.listKarigarsWorstFirst],
  // The signed-in user's own access ended: nothing to refetch, the bridge ends the session. For
  // another user (not sent today: the audience is that user) the owner's list is stale.
  'user.access_changed': (e, me) => (e.entityId === me.userId ? [] : [R.listUsers]),
  'user.list_changed': () => [R.listUsers],
  'notification.changed': () => [R.listMyNotifications],
  // Lead lateness depends on the lead timer (EP-13-S14 AC1); the wishes consent line on the auto-send switch (EP-33-S3).
  'settings.changed': () => [R.readSettings, R.listSettingChanges, R.listLeads, R.listWishesQueue, R.readTodayCards, R.readOwnerQueue, R.readAgeingAlert, R.readRailBadges],
  // A set was made, changed or sold: the sets, and every open piece read, so a drawer names its set at once.
  'set.changed': () => [R.listSets, R.readSet, R.readPiece],
  // EP-22 G26 events (Q2): a release adds pieces and can take a design off Sold out; a scrap, a
  // stop and a clear move a piece between the chips and change the pure gold on the floor.
  'parcel.released': () => [
    R.listPieces,
    R.readStockTotals,
    R.listSoldOutDesigns,
    R.listParcels,
    R.readParcel,
    R.readTodayCards,
    R.readOwnerQueue,
    R.readWentThroughToday,
    R.readGoldLocations,
    R.listKarigarsWorstFirst,
    R.readAgeingAlert,
    R.readLeadRouting,
    R.listLeadLineMatches,
    R.readShowcaseFigures,
    R.readRailBadges,
  ],
  // A sale or scrap voids the piece's open edit inside updatePieceState (EP-25-S11). A scrap also
  // closes the scrap request and puts the gold back in the pool (EP-27-S10).
  'piece.scrapped': (e) => [
    thePiece(e),
    R.listSets,
    R.readSet,
    R.listPieces,
    R.readStockTotals,
    R.listSoldOutDesigns,
    R.readOwnerQueue,
    R.readGoldLocations,
    R.readAgeingAlert,
    R.readScrapRequest,
    R.listPendingScrapRequests,
    R.listAgedPieces,
    R.listEditProposals,
    R.readEditProposal,
    R.listPieceEditHistory,
    R.readLeadRouting,
    R.listLeadLineMatches,
    R.readShowcaseFigures,
    R.readBroadcastDraft,
    R.readBroadcastPreview,
    R.readShowcaseDraft,
    R.listShareablePieces,
    R.readRailBadges,
  ],
  // EP-27-S10 (G26): a request parks the piece with the owner and a decline puts it back in stock, so
  // both move the piece between the chips, change the pending scrap list and the request, and
  // change the pure gold on the floor.
  'scrap.requested': (e) => scrapMove(e),
  'scrap.declined': (e) => scrapMove(e),
  // On approval: a piece goes out, comes back, is held for a weight difference or is sold from the memo.
  'approval.moved': (e) => [
    thePiece(e),
    R.listPieces,
    R.readStockTotals,
    R.readShowcaseFigures,
    R.readRailBadges,
    R.readOwnerQueue,
    R.listApprovals,
    R.readApproval,
  ],
  'problem.raised': (e) => [
    thePiece(e),
    R.listSets,
    R.readSet,
    R.listPieces,
    R.readStockTotals,
    R.listSoldOutDesigns,
    R.readProblemsOn,
    R.listOpenProblems,
    R.readOwnerQueue,
    R.readGoldLocations,
    R.readAgeingAlert,
    R.readTodayCards,
    R.readLeadRouting,
    R.listLeadLineMatches,
    R.readShowcaseFigures,
    R.readRailBadges,
  ],
  // EP-24-S12: a parcel's problem cleared. The parcel reopens (its pieces leave With QC) or stays
  // stopped; either way its banner and the owner's cards change.
  'parcel.problem_cleared': () => [
    R.readParcel,
    R.readParcelVerdict,
    R.listParcels,
    R.listPieces,
    R.listOpenProblems,
    R.readProblemsOn,
    R.readOwnerQueue,
    R.readGoldLocations,
    R.readAgeingAlert,
    R.readTodayCards,
    R.readShowcaseFigures,
    R.readRailBadges,
  ],
  'problem.cleared': (e) => [
    thePiece(e),
    R.listSets,
    R.readSet,
    R.listPieces,
    R.readStockTotals,
    R.listSoldOutDesigns,
    R.readProblemsOn,
    R.listOpenProblems,
    R.readOwnerQueue,
    R.readGoldLocations,
    R.readAgeingAlert,
    R.readTodayCards,
    R.readLeadRouting,
    R.listLeadLineMatches,
    R.readShowcaseFigures,
    R.readRailBadges,
  ],
};

const TOPIC_BY_NAME: ReadonlyMap<string, LiveTopic> = new Map(
  (Object.keys(LIVE_CATALOGUE) as LiveTopic[]).map((topic) => [LIVE_CATALOGUE[topic].name, topic]),
);

/** The catalogue topic of an event, found by its name; undefined for a name the catalogue lacks. */
export const topicOfEvent = (e: Pick<LiveEnvelope, 'name'>): LiveTopic | undefined => TOPIC_BY_NAME.get(e.name);

/** The reads `e` affects; [] for an event the catalogue does not know. */
export function queriesForEvent(e: LiveEnvelope, me: EventMe): QueryRef[] {
  const topic = topicOfEvent(e);
  return topic ? EVENT_QUERIES[topic](e, me) : [];
}
