import { contract, LIVE_CATALOGUE, type LiveEnvelope, type LiveTopic } from '@goldsmith/shared';
import { describe, expect, it } from 'vitest';
import { EVENT_QUERIES, PLANNED_READS, queriesForEvent, QUERY_REFS, REAL_READS, topicOfEvent } from './event-query-map';

/** The 10 events of PRODUCTION-SCOPE section 1, by name. */
const PRODUCTION_SCOPE_NAMES = [
  'Piece billed by one staff member',
  'Parcel stopped (mismatch or raised problem)',
  'Edit proposed / token sent',
  'Edit applied',
  'Lead arrived / passed its SLA',
  'Karigar job status changed',
  'Parcel handed over by karigar',
  'Tag saved on a shared parcel',
  'Metal pool changed',
  'User deactivated or role changed',
];
const me = { userId: 'u-me' };
const topics = Object.keys(LIVE_CATALOGUE) as LiveTopic[];
const envelope = (topic: LiveTopic, over: Partial<LiveEnvelope> = {}): LiveEnvelope => ({
  seq: 1,
  name: LIVE_CATALOGUE[topic].name,
  entityType: LIVE_CATALOGUE[topic].entityType,
  entityId: 'TAG-8841',
  entityVersion: 2,
  emittedAt: '2026-11-21T10:00:00.000Z',
  audience: { channels: ['role:staff'] },
  ...over,
});
const opsOf = (topic: LiveTopic, over?: Partial<LiveEnvelope>) => queriesForEvent(envelope(topic, over), me).map((r) => r.op);

describe('event to query map (S8 AC2)', () => {
  it('has an entry for every LIVE_CATALOGUE topic and no other', () => {
    expect(Object.keys(EVENT_QUERIES).sort()).toEqual(Object.keys(LIVE_CATALOGUE).sort());
  });

  it('a topic missing from the map is a type error', () => {
    // @ts-expect-error every LiveTopic needs an entry
    const incomplete: typeof EVENT_QUERIES = { 'piece.billed': () => [] };
    expect(Object.keys(incomplete)).toHaveLength(1);
  });

  it('covers all 10 PRODUCTION-SCOPE section 1 names, and each is found by name', () => {
    const names = topics.map((t) => LIVE_CATALOGUE[t].name);
    for (const name of PRODUCTION_SCOPE_NAMES) {
      expect(names).toContain(name);
      expect(topicOfEvent({ name })).toBeDefined();
    }
    expect(topicOfEvent({ name: 'Something unknown' })).toBeUndefined();
    expect(queriesForEvent({ ...envelope('piece.billed'), name: 'Something unknown' }, me)).toEqual([]);
  });

  it('every read named is a real contract operation or a planned read, and the planned ones are not yet real', () => {
    for (const op of REAL_READS) expect(Object.hasOwn(contract, op)).toBe(true);
    for (const op of PLANNED_READS) expect(Object.hasOwn(contract, op)).toBe(false);
    const known = new Set<string>(Object.keys(QUERY_REFS));
    for (const topic of topics) for (const op of opsOf(topic)) expect(known.has(op)).toBe(true);
  });

  it('S8 AC3: piece billed refetches the piece, stock lists, stock totals, Today, sale lists, suggestions, the edit reads and the badges', () => {
    expect(opsOf('piece.billed')).toEqual([
      'readPiece',
      'listSets',
      'readSet',
      'listPieces',
      'readStockTotals',
      'readTodayCards',
      'readShowcaseFigures',
      'listStockOuts',
      'readStockOut',
      'readStockOutToday',
      'listAuditEntries',
      'listSuggestions',
      'listEditProposals',
      'readEditProposal',
      'listPieceEditHistory',
      'readOwnerQueue',
      'readWentThroughToday',
      'readGoldLocations',
      'readAgeingAlert',
      'readLeadRouting',
      'listLeadLineMatches',
      'readBroadcastDraft',
      'readBroadcastPreview',
      'readShowcaseDraft',
      'listShareablePieces',
      'listApprovals',
      'readApproval',
      'readRailBadges',
    ]);
    expect(queriesForEvent(envelope('piece.billed'), me)[0]).toEqual({ op: 'readPiece', input: { tagNo: 'TAG-8841' } });
  });
  it('a set change refetches the sets and every open piece read; a piece event refetches the sets so a member shows its status', () => {
    for (const op of ['listSets', 'readSet'] as const) expect(REAL_READS).toContain(op);
    expect(opsOf('set.changed', { entityId: 'SET-001' })).toEqual(['listSets', 'readSet', 'readPiece']);
    for (const topic of ['piece.billed', 'piece.scrapped', 'problem.raised', 'problem.cleared', 'scrap.requested', 'scrap.declined'] as const) {
      expect(opsOf(topic), topic).toEqual(expect.arrayContaining(['listSets', 'readSet']));
    }
  });
  it('EP-22-S7, S8, S9, S10: the stock reads are real and every stock event refetches the list and the totals', () => {
    for (const op of ['listPieces', 'readStockTotals'] as const) expect(REAL_READS).toContain(op);
    expect(PLANNED_READS as readonly string[]).not.toContain('listInStockPieces');
    for (const topic of ['piece.billed', 'parcel.released', 'piece.scrapped', 'problem.raised', 'problem.cleared'] as const) {
      expect(opsOf(topic), topic).toEqual(expect.arrayContaining(['listPieces', 'readStockTotals', 'readRailBadges']));
    }
    for (const topic of ['piece.scrapped', 'problem.raised', 'problem.cleared'] as const) {
      expect(queriesForEvent(envelope(topic), me)[0], topic).toEqual({ op: 'readPiece', input: { tagNo: 'TAG-8841' } });
    }
    expect(opsOf('parcel.released', { entityType: 'parcel', entityId: 'BATCH-2026-044' })).toEqual(
      expect.arrayContaining(['listParcels', 'readParcel']),
    );
    expect(opsOf('parcel.stopped')).toContain('listPieces');
    expect(opsOf('edit.applied')).toEqual([
      'readPiece',
      'listPieces',
      'readStockTotals',
      'listEditProposals',
      'readEditProposal',
      'listPieceEditHistory',
      'readOwnerQueue',
      'readGoldLocations',
      'readAgeingAlert',
      'listLeadLineMatches',
      'readShowcaseFigures',
      'readRailBadges',
    ]);
  });

  it('EP-30-S3, S6, S8: a sale, scrap, stop, clear and release refetch the lead lines and their matches; a lead state change and a job status change refetch the lines', () => {
    for (const op of ['readLeadRouting', 'listLeadLineMatches'] as const) expect(REAL_READS).toContain(op);
    for (const topic of ['piece.billed', 'piece.scrapped', 'problem.raised', 'problem.cleared', 'parcel.released'] as const) {
      expect(opsOf(topic), topic).toEqual(expect.arrayContaining(['readLeadRouting', 'listLeadLineMatches']));
    }
    expect(opsOf('edit.applied')).toContain('listLeadLineMatches');
    expect(opsOf('edit.applied')).not.toContain('readLeadRouting');
    for (const topic of ['lead.alert', 'karigar_job.status_changed'] as const) {
      expect(opsOf(topic), topic).toContain('readLeadRouting');
      expect(opsOf(topic), topic).not.toContain('listLeadLineMatches');
    }
  });
  it('the owner lead tiles: the audit read refetches on a sale, a lead alert and a job status change', () => {
    expect(REAL_READS).toContain('listAuditEntries');
    for (const topic of ['piece.billed', 'lead.alert', 'karigar_job.status_changed'] as const) expect(opsOf(topic), topic).toContain('listAuditEntries');
  });
  it('S16 AC2: exactly the topics that refresh badges name readRailBadges', () => {
    for (const topic of topics) {
      expect(opsOf(topic).includes('readRailBadges'), topic).toBe(LIVE_CATALOGUE[topic].refreshesBadges);
    }
  });

  it('S8 AC4: parcel stopped names the parcel, Decisions and Today reads', () => {
    expect(opsOf('parcel.stopped')).toEqual(expect.arrayContaining(['readParcel', 'readOwnerQueue', 'readTodayCards']));
  });

  it('EP-25-S12: every edit event, a sale and a scrap refetch the edit queue, the proposal and the edit history', () => {
    for (const op of ['listEditProposals', 'readEditProposal', 'listPieceEditHistory'] as const) expect(REAL_READS).toContain(op);
    for (const topic of ['edit.proposed', 'edit.applied', 'piece.billed', 'piece.scrapped'] as const) {
      expect(opsOf(topic), topic).toEqual(expect.arrayContaining(['listEditProposals', 'readEditProposal', 'listPieceEditHistory']));
    }
  });
  it('EP-27-S10: a scrap request and a decline refetch the piece, the stock reads, the owner\'s scrap reads and the badges', () => {
    for (const topic of ['scrap.requested', 'scrap.declined'] as const) {
      expect(queriesForEvent(envelope(topic), me)[0], topic).toEqual({ op: 'readPiece', input: { tagNo: 'TAG-8841' } });
      expect(opsOf(topic), topic).toEqual(
        expect.arrayContaining([
          'listPieces',
          'readStockTotals',
          'readOwnerQueue',
          'readScrapRequest',
          'listPendingScrapRequests',
          'listAgedPieces',
          'readShowcaseFigures',
          'readRailBadges',
        ]),
      );
    }
  });
  it('on approval: a piece moved on or off approval refetches the piece, the stock reads, the showcase figures, the owner queue, the memo reads and the badges', () => {
    expect(queriesForEvent(envelope('approval.moved'), me)[0]).toEqual({ op: 'readPiece', input: { tagNo: 'TAG-8841' } });
    expect(opsOf('approval.moved')).toEqual(
      expect.arrayContaining(['listPieces', 'readStockTotals', 'readShowcaseFigures', 'readOwnerQueue', 'readRailBadges', 'listApprovals', 'readApproval']),
    );
    expect(opsOf('piece.billed')).toEqual(expect.arrayContaining(['listApprovals', 'readApproval']));
  });
  it('EP-27-S10: a scrap refetches the request, the owner\'s pending list, the aged list, the stock reads, the edit reads and the badges', () => {
    for (const op of ['readScrapRequest', 'listPendingScrapRequests', 'listAgedPieces'] as const) expect(REAL_READS).toContain(op);
    expect(opsOf('piece.scrapped')).toEqual(
      expect.arrayContaining([
        'readScrapRequest',
        'listPendingScrapRequests',
        'listAgedPieces',
        'listPieces',
        'readStockTotals',
        'listEditProposals',
        'readEditProposal',
        'listPieceEditHistory',
        'readRailBadges',
      ]),
    );
  });
  it('EP-34-S8: a sale or a scrap refetches a broadcast draft, its preview, a showcase draft and the picker, so a piece that left stock drops off', () => {
    for (const op of ['readBroadcastDraft', 'readBroadcastPreview', 'readShowcaseDraft', 'listShareablePieces'] as const) expect(REAL_READS).toContain(op);
    for (const topic of ['piece.billed', 'piece.scrapped'] as const) {
      expect(opsOf(topic), topic).toEqual(
        expect.arrayContaining(['readBroadcastDraft', 'readBroadcastPreview', 'readShowcaseDraft', 'listShareablePieces']),
      );
    }
  });
  it('edit applied refetches that piece by its tag', () => {
    expect(queriesForEvent(envelope('edit.applied'), me)[0]).toEqual({ op: 'readPiece', input: { tagNo: 'TAG-8841' } });
  });

  it('the other events follow epic section 11', () => {
    expect(opsOf('edit.proposed')).toEqual(expect.arrayContaining(['readOwnerQueue', 'readPiece']));
    expect(opsOf('lead.alert')).toEqual(expect.arrayContaining(['listLeads', 'readTodayCards', 'readOwnerQueue']));
    // EP-28-S13: an open lead drawer and the late-lead list follow the lead too.
    expect(opsOf('lead.alert')).toEqual(expect.arrayContaining(['readLead', 'readLateLeads']));
    expect(opsOf('karigar_job.status_changed')).toEqual(
      expect.arrayContaining(['readJob', 'readJobTracker', 'readOverdueJobs', 'readJobSettlement', 'readOwnerQueue', 'readMyJob', 'listKarigars', 'readKarigarScorecard']),
    );
    expect(opsOf('parcel.handed_over')).toEqual(expect.arrayContaining(['listParcels', 'readTodayCards']));
    expect(opsOf('tag.saved')).toEqual(['readParcel', 'readParcelVerdict', 'readTodayCards', 'readShowcaseFigures']);
    expect(opsOf('metal_pool.changed')).toEqual([
      'readPoolBalance',
      'listPoolEntries',
      'readCustodySummary',
      'readGoldWithKarigar',
      'listKarigars',
      'readKarigarScorecard',
      'readGoldLocations',
      'listKarigarsWorstFirst',
    ]);
  });

  it('EP-23-S3, S7, S13 AC5: tag.saved and parcel.stopped refetch the verdict; a job status change refetches the recent gaps', () => {
    expect(opsOf('tag.saved')).toContain('readParcelVerdict');
    expect(opsOf('parcel.stopped')).toContain('readParcelVerdict');
    // EP-20-S7's reset after a send-back clears the verdict an open match screen shows.
    expect(opsOf('parcel.handed_over')).toEqual(expect.arrayContaining(['readParcel', 'readParcelVerdict']));
    expect(opsOf('karigar_job.status_changed')).toContain('readKarigarRecentGaps');
    for (const op of ['readParcelVerdict', 'readKarigarRecentGaps'] as const) expect(REAL_READS).toContain(op);
  });
  it('EP-24-S8, S11, S12: every stop and clear refetches the problem banners and the owner\'s cards', () => {
    for (const op of ['listOpenProblems', 'readProblemsOn'] as const) expect(REAL_READS).toContain(op);
    for (const topic of ['parcel.stopped', 'parcel.problem_cleared', 'problem.raised', 'problem.cleared', 'karigar_job.status_changed'] as const) {
      expect(opsOf(topic), topic).toEqual(expect.arrayContaining(['readProblemsOn', 'listOpenProblems']));
    }
    expect(opsOf('parcel.problem_cleared', { entityType: 'parcel', entityId: 'BATCH-2026-044' })).toEqual([
      'readParcel',
      'readParcelVerdict',
      'listParcels',
      'listPieces',
      'listOpenProblems',
      'readProblemsOn',
      'readOwnerQueue',
      'readGoldLocations',
      'readAgeingAlert',
      'readTodayCards',
      'readShowcaseFigures',
      'readRailBadges',
    ]);
  });
  it('EP-20-S11 AC1: a job status change refetches the karigar bench and job list, which are real reads', () => {
    expect(opsOf('karigar_job.status_changed')).toEqual(expect.arrayContaining(['readMyBench', 'listMyJobs', 'readMyJob']));
    for (const op of ['readMyBench', 'listMyJobs'] as const) expect(REAL_READS).toContain(op);
    expect(PLANNED_READS as readonly string[]).not.toContain('readKarigarJobs');
  });
  it('EP-20-S9, S10a: a job status change also refetches the gold with the karigar and the job attachments', () => {
    expect(opsOf('karigar_job.status_changed')).toEqual(expect.arrayContaining(['readGoldWithKarigar', 'listAttachments']));
    expect(REAL_READS).toContain('listAttachments');
  });
  it('EP-19-S7: the job reads are real contract reads, not planned ones', () => {
    for (const op of ['readJob', 'readJobTracker', 'readOverdueJobs', 'readJobSettlement'] as const) {
      expect(REAL_READS).toContain(op);
      expect(PLANNED_READS as readonly string[]).not.toContain(op);
    }
  });
  it('EP-32-S12: the five Decisions reads are real, listDecisions is gone, and each event refetches the reads of plan step 7', () => {
    const five = ['readOwnerQueue', 'readWentThroughToday', 'readGoldLocations', 'listKarigarsWorstFirst', 'readAgeingAlert'] as const;
    for (const op of five) {
      expect(REAL_READS).toContain(op);
      expect(Object.hasOwn(contract, op)).toBe(true);
    }
    expect(PLANNED_READS as readonly string[]).not.toContain('readOwnerQueue');
    const queue = [
      'parcel.stopped',
      'edit.proposed',
      'edit.applied',
      'lead.alert',
      'karigar_job.status_changed',
      'settings.changed',
      'parcel.released',
      'piece.scrapped',
      'piece.billed',
      'problem.raised',
      'problem.cleared',
      'parcel.problem_cleared',
      'scrap.requested',
      'scrap.declined',
      'approval.moved',
    ] as const;
    for (const topic of queue) expect(opsOf(topic), topic).toContain('readOwnerQueue');
    const owners = (op: (typeof five)[number]) => topics.filter((t) => opsOf(t).includes(op)).sort();
    expect(owners('readOwnerQueue')).toEqual([...queue].sort());
    expect(owners('readWentThroughToday')).toEqual(['parcel.released', 'piece.billed']);
    const problems = ['parcel.problem_cleared', 'problem.cleared', 'problem.raised'];
    expect(owners('readGoldLocations')).toEqual(
      ['edit.applied', 'karigar_job.status_changed', 'metal_pool.changed', 'parcel.released', 'piece.billed', 'piece.scrapped', ...problems].sort(),
    );
    expect(owners('listKarigarsWorstFirst')).toEqual(['karigar_job.status_changed', 'metal_pool.changed', 'parcel.released']);
    expect(owners('readAgeingAlert')).toEqual(
      ['edit.applied', 'parcel.released', 'piece.billed', 'piece.scrapped', 'settings.changed', ...problems].sort(),
    );
    // The rail badge follows the queue total (same counting rule), so every event that refetches the queue refetches it.
    expect(owners('readOwnerQueue').filter((t) => !opsOf(t).includes('readRailBadges'))).toEqual([]);
  });
  it('S15 AC5: another user\'s change refetches the user list; the signed-in user\'s own access event refetches nothing', () => {
    expect(opsOf('user.access_changed', { entityId: 'u-other' })).toEqual(['listUsers']);
    expect(opsOf('user.access_changed', { entityId: me.userId })).toEqual([]);
  });

  it('S9 AC2: user list changed refetches the user list', () => {
    expect(opsOf('user.list_changed', { entityId: 'u-new' })).toEqual(['listUsers']);
  });
  it('EP-11-S10 AC2: notification changed refetches the in-app notification list', () => {
    expect(opsOf('notification.changed', { entityId: 'NT-2026-00001' })).toEqual(['listMyNotifications']);
  });

  it('EP-13-S14 AC1/AC5, EP-33-S3: setting changed refetches the shop rules, their history, the lead inbox and the wishes queue', () => {
    expect(opsOf('settings.changed', { entityId: 'leadSlaHours' })).toEqual([
      'readSettings',
      'listSettingChanges',
      'listLeads',
      'listWishesQueue',
      'readTodayCards',
      'readOwnerQueue',
      'readAgeingAlert',
      'readRailBadges',
    ]);
  });
  it('EP-31-S11: the Today reads are real, the cards and figures follow the events that move them, and the wishes read follows its own send', () => {
    for (const op of ['readTodayCards', 'readShowcaseFigures', 'listWishesDueToday', 'findPieceByTerm'] as const) {
      expect(REAL_READS).toContain(op);
      expect(PLANNED_READS as readonly string[]).not.toContain(op);
    }
    for (const topic of ['piece.billed', 'edit.applied', 'parcel.released', 'piece.scrapped', 'problem.raised', 'problem.cleared', 'parcel.stopped', 'parcel.problem_cleared', 'tag.saved'] as const) {
      expect(opsOf(topic), topic).toContain('readShowcaseFigures');
    }
    for (const topic of ['karigar_job.status_changed', 'settings.changed', 'tag.saved', 'parcel.handed_over', 'lead.alert'] as const) {
      expect(opsOf(topic), topic).toContain('readTodayCards');
    }
    // The figures do not follow a lead, a hand-over or a job (nothing there moves a count or a weight).
    for (const topic of ['lead.alert', 'parcel.handed_over', 'karigar_job.status_changed'] as const) {
      expect(opsOf(topic), topic).not.toContain('readShowcaseFigures');
    }
  });
});
