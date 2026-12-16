/**
 * EP-24-S2: every state change on a stopped parcel, job or piece is refused with the stopped
 * sentence, and the target row's version does not move. Each target is stopped by the real
 * raiseProblem. GUARDED lists the operations with their call on a stopped target; EXEMPT lists the
 * operations that name a target but are not refused by the stop, each with the reason. The meta
 * test walks the shared contract: every create or command whose input names a parcel, a job or a
 * piece must be in one of the two lists, and the failure names any that is in neither.
 */
import { contract, JOB_MESSAGES, PARCEL_MESSAGES, PIECE_MESSAGES, type ProblemTargetKind } from '@goldsmith/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type JobShop, jobVersion, newJobShop, sendJob } from '../karigar-jobs/job-api-helpers.js';
import { checkAll, PARCEL, stoppedParcel, twelveTagged } from '../match-gate/match-gate-helpers.js';
import { MANIFEST_12, newParcelShop, type ParcelShop, parcelVersion, pieceVersion, refused, TAG_9108, WHOLE_PARCEL } from '../parcels/parcel-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import type { Answer } from '../support/concurrency.js';
import { movePiece, raise, stockPiece, versionOf } from './problem-test-helpers.js';
/** Input keys that name a parcel, a job or a piece. */
const TARGET_KEYS = ['parcelId', 'jobId', 'tagNo', 'pieceId', 'targetId'];
type Shop = ParcelShop | JobShop;
interface Stopped {
  s: Shop;
  kind: ProblemTargetKind;
  /** The stopped parcel code, job code or tag number. */
  id: string;
}
interface Guarded {
  kind: ProblemTargetKind;
  /** Stop a target of the kind this call needs. */
  stop: 'parcel' | 'job' | 'draftPiece' | 'ownerPiece' | 'stockPiece';
  call: (h: Harness, t: Stopped) => Promise<Answer>;
}
/** Operations refused on a stopped target, with the call that proves it; non-contract keys are internal paths. */
const GUARDED: Record<string, Guarded[]> = {
  addParcelWeighings: [
    {
      kind: 'parcel',
      stop: 'parcel',
      call: async (h, { s }) =>
        h.call(
          'addParcelWeighings',
          { parcelId: PARCEL, version: await parcelVersion(h, s as ParcelShop, PARCEL), weighings: [{ scaleId: 'SC-BENCH', grossG: '10.0000', stoneG: '0.0000' }] },
          { session: s.staff },
        ),
    },
  ],
  removeParcelWeighing: [
    {
      kind: 'parcel',
      stop: 'parcel',
      call: async (h, { s }) =>
        h.call('removeParcelWeighing', { parcelId: PARCEL, version: await parcelVersion(h, s as ParcelShop, PARCEL), trayNo: 1 }, { session: s.staff }),
    },
  ],
  recordParcelTagWeight: [
    {
      kind: 'parcel',
      stop: 'parcel',
      call: async (h, { s }) =>
        h.call(
          'recordParcelTagWeight',
          { parcelId: PARCEL, version: await parcelVersion(h, s as ParcelShop, PARCEL), tagWeight: { value: '5', unit: 'mg' } },
          { session: s.staff },
        ),
    },
  ],
  recordParcelArrival: [
    {
      kind: 'parcel',
      stop: 'parcel',
      call: async (h, { s }) =>
        h.call(
          'recordParcelArrival',
          { parcelId: PARCEL, version: await parcelVersion(h, s as ParcelShop, PARCEL), weighings: WHOLE_PARCEL, manifest: MANIFEST_12 },
          { session: s.staff },
        ),
    },
  ],
  saveTag: [{ kind: 'parcel', stop: 'parcel', call: (h, { s }) => h.call('saveTag', { ...TAG_9108, tagNo: 'TAG-9199' }, { session: s.staff }) }],
  updateTag: [
    { kind: 'parcel', stop: 'parcel', call: (h, { s }) => updateTag(h, s as ParcelShop, 'TAG-9101') },
    { kind: 'piece', stop: 'draftPiece', call: (h, { s, id }) => updateTag(h, s as ParcelShop, id) },
  ],
  qcTick: [
    { kind: 'parcel', stop: 'parcel', call: (h, { s }) => qcTick(h, s, 'TAG-9101') },
    { kind: 'piece', stop: 'draftPiece', call: (h, { s, id }) => qcTick(h, s, id) },
  ],
  sendTagBack: [
    { kind: 'parcel', stop: 'parcel', call: (h, { s }) => sendTagBack(h, s as ParcelShop, 'TAG-9101') },
    { kind: 'piece', stop: 'draftPiece', call: (h, { s, id }) => sendTagBack(h, s as ParcelShop, id) },
  ],
  releaseParcel: [
    {
      kind: 'parcel',
      stop: 'parcel',
      call: async (h, { s }) => h.call('releaseParcel', { parcelId: PARCEL, version: await parcelVersion(h, s as ParcelShop, PARCEL) }, { session: s.staff }),
    },
  ],
  ownerRecheckTag: [
    {
      kind: 'piece',
      stop: 'ownerPiece',
      call: async (h, { s, id }) =>
        h.call('ownerRecheckTag', { parcelId: PARCEL, version: await parcelVersion(h, s as ParcelShop, PARCEL), tagNo: id }, { session: s.owner }),
    },
  ],
  acceptJob: [jobCall('acceptJob', { confirmedDate: '2026-11-26' })],
  startJob: [jobCall('startJob')],
  markJobReady: [jobCall('markJobReady')],
  handOver: [jobCall('handOver')],
  cancelJob: [jobCall('cancelJob', { reason: 'Customer changed the design' }, 'staff')],
  proposeEdit: [
    {
      kind: 'piece',
      stop: 'stockPiece',
      call: (h, { s, id }) => h.call('proposeEdit', { tagNo: id, field: 'name', to: 'Kundan Choker', reason: 'The name on the tag is wrong' }, { session: s.staff }),
    },
  ],
  'sale (updatePieceState to billed, EP-26)': [{ kind: 'piece', stop: 'stockPiece', call: (h, t) => movePiece(h.pool, t.s.shop, rajesh(t.s), t.id, 'billed') }],
  'scrap (updatePieceState to scrapped, EP-27)': [{ kind: 'piece', stop: 'stockPiece', call: (h, t) => movePiece(h.pool, t.s.shop, rajesh(t.s), t.id, 'scrapped') }],
};
/** Operations that name a target but are not refused by a stop, and why. */
const EXEMPT: Record<string, string> = {
  raiseProblem: 'a second problem on a stopped target is allowed (S3 AC4, S4 AC3, S10)',
  clearProblem: 'the only way to start the line again; it names a problem, not the target (S2 AC5, S9)',
  ownerSendBack: 'the owner exit refuses with its own "Clear the raised problem first." (EP-23-S9)',
  ownerAcceptLoss: 'the owner exit refuses with its own "Clear the raised problem first." (EP-23-S11)',
  ownerRecheckTag: 'on the parcel it refuses with its own "Clear the raised problem first." (EP-23-S10); a stopped piece is GUARDED',
  requestScrap: 'a stopped piece is not in stock, so the request refuses it with its own "<tag> is not in stock." (EP-27-S3 AC3)',
  returnApprovalPiece: 'a stopped piece is never on a memo (only an in-stock piece goes out and an on-approval piece cannot be stopped), so its tag is refused as not on the memo (approvals/return-approval-piece.test.ts)',
  ownerDecideApprovalReturn: 'a stopped piece is never on a memo (only an in-stock piece goes out and an on-approval piece cannot be stopped), so its tag is refused as not on the memo (approvals/owner-decision.test.ts)',
  addPieceToSet: 'a piece goes into a set only while it is in stock, so a stopped piece is refused with its own "<tag> is not in stock, so it cannot go into a set." (sets/sets.test.ts)',
  removePieceFromSet: 'taking a piece out of a set changes no state of the piece and reads none, so a stopped piece can still be removed; that is how a set is cleared before it is sold (sets/sets.test.ts)',
  updateJobNote: 'the bench note is a message to the desk, not a move of the job (EP-20-S10a)',
  setPieceDesign: 'linking a design changes no state, weight or tag of the piece (EP-15)',
  createReturnEntry: 'a gold return is a pool entry against the job, not a move of the job (EP-18)',
  linkLeadLineToStock: 'a link only reads the piece and refuses one that is not in stock, so a stopped piece gets the not-in-stock sentence of its own, tested in link-line.test.ts (EP-30-S4)',
  unlinkLeadLine: 'an unlink only removes the lead\'s reference to the piece and reads no piece state, so a stopped piece can still be unlinked; tested in unlink-line.test.ts (EP-30-S7)',
  joinParcelPresence: 'presence only says who has the parcel open; nothing is written to it (EP-21-S11)',
  leaveParcelPresence: 'presence only says who has the parcel open; nothing is written to it (EP-21-S11)',
};
const SENTENCE: Record<ProblemTargetKind, string> = { parcel: PARCEL_MESSAGES.stopped, job: JOB_MESSAGES.stopped, piece: PIECE_MESSAGES.stopped };
function rajesh(s: Shop) {
  return { id: s.staffId, name: 'Rajesh Verma', role: 'staff' as const };
}
function jobCall(op: string, extra: Record<string, unknown> = {}, as: 'karigar' | 'staff' = 'karigar'): Guarded {
  return {
    kind: 'job',
    stop: 'job',
    call: async (h, { s, id }) => h.call(op, { jobId: id, version: await jobVersion(h, s as JobShop, id), ...extra }, { session: s[as] }),
  };
}
async function updateTag(h: Harness, s: ParcelShop, tagNo: string) {
  return h.call(
    'updateTag',
    { parcelId: PARCEL, tagNo, kindId: 'CAT-001', name: 'Retagged', grossG: '40.0000', stoneG: '3.0000', scaleId: 'SC-BENCH', version: await pieceVersion(h, s, tagNo) },
    { session: s.staff },
  );
}
function qcTick(h: Harness, s: Shop, tagNo: string) {
  return h.call('qcTick', { parcelId: PARCEL, tagNo, reweighG: '40.0000', scaleAgrees: true, hallmark: true, deductions: true }, { session: s.staff });
}
async function sendTagBack(h: Harness, s: ParcelShop, tagNo: string) {
  return h.call('sendTagBack', { parcelId: PARCEL, tagNo, version: await pieceVersion(h, s, tagNo), reason: 'Weigh it again' }, { session: s.staff });
}
/** Create and command operations whose input names a target and that neither list holds. */
function unlisted(ops: Record<string, { kind: string; input: unknown }>, listed: readonly string[]): string[] {
  return Object.entries(ops)
    .filter(([, op]) => op.kind === 'create' || op.kind === 'command')
    .filter(([, op]) => Object.keys((op.input as { shape?: Record<string, unknown> }).shape ?? {}).some((k) => TARGET_KEYS.includes(k)))
    .map(([name]) => name)
    .filter((name) => !listed.includes(name))
    .sort();
}
describe('EP-24-S2 AC4 the guard list covers the contract', () => {
  const listed = [...Object.keys(GUARDED), ...Object.keys(EXEMPT)];
  it('S2 AC4: every create or command naming a parcel, job or piece is GUARDED or EXEMPT', () => {
    expect(unlisted(contract as unknown as Record<string, { kind: string; input: unknown }>, listed), 'operations with no stopped-target test and no exemption').toEqual([]);
  });
  it('S2 AC4: an operation naming a target that is in neither list is reported by name', () => {
    const extra = { ...contract, scrapPiece: { kind: 'command', input: { shape: { tagNo: null, reason: null } } } };
    expect(unlisted(extra as unknown as Record<string, { kind: string; input: unknown }>, listed)).toEqual(['scrapPiece']);
  });
  it('S2 AC4: every listed contract name is a real operation, and every exemption gives a reason', () => {
    const names = Object.keys(contract);
    for (const op of listed.filter((o) => !o.includes(' '))) expect(names, op).toContain(op);
    for (const [op, reason] of Object.entries(EXEMPT)) expect(reason.length, op).toBeGreaterThan(20);
  });
});
describeDb('EP-24-S2 every transition on a stopped target is refused', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });
  const raised = async (session: string, kind: ProblemTargetKind, id: string) => {
    const res = await raise(h, session, kind, id, 'Stop: checking this');
    if (res.status !== 200) throw new Error(`raiseProblem on ${id} answered ${res.status} ${JSON.stringify(res.body)}`);
  };
  /** A target of the kind the call needs, stopped by the real raiseProblem. */
  const stop = async (how: Guarded['stop']): Promise<Stopped> => {
    if (how === 'job') {
      const s = await newJobShop(h);
      const id = await sendJob(h, s);
      await raised(s.staff, 'job', id);
      return { s, kind: 'job', id };
    }
    const s = await newParcelShop(h);
    if (how === 'stockPiece') {
      await stockPiece(h, s.shop, 'TAG-8802');
      await raised(s.staff, 'piece', 'TAG-8802');
      return { s, kind: 'piece', id: 'TAG-8802' };
    }
    if (how === 'ownerPiece') {
      await stoppedParcel(h, s);
      await raised(s.staff, 'piece', 'TAG-9105');
      return { s, kind: 'piece', id: 'TAG-9105' };
    }
    const parcelId = await twelveTagged(h, s);
    await checkAll(h, s, parcelId);
    if (how === 'draftPiece') {
      await raised(s.staff, 'piece', 'TAG-9105');
      return { s, kind: 'piece', id: 'TAG-9105' };
    }
    await raised(s.staff, 'parcel', PARCEL);
    return { s, kind: 'parcel', id: PARCEL };
  };
  const cases = Object.entries(GUARDED).flatMap(([op, list]) => list.map((g) => [`${op} on a stopped ${g.kind}`, g] as const));
  it.each(cases)('S2 AC1-AC3: %s is refused with the stopped sentence and the row version stays', async (_name, g) => {
    const t = await stop(g.stop);
    const before = await versionOf(h, t.s.shop, g.kind, t.id);
    expect(await g.call(h, t)).toEqual(refused(SENTENCE[g.kind]));
    expect(await versionOf(h, t.s.shop, g.kind, t.id)).toBe(before);
  });
  it('S2 AC1: on BATCH-2026-044 with an open raised problem a tag save, a check and a release write nothing', async () => {
    const t = await stop('parcel');
    const count = async () => (await h.pool.query<{ n: number }>('select count(*)::int as n from audit_entries where shop_id = $1', [t.s.shop.shopId])).rows[0].n;
    const entries = await count();
    for (const g of [GUARDED.saveTag[0], GUARDED.qcTick[0], GUARDED.releaseParcel[0]]) expect(await g.call(h, t)).toEqual(refused(PARCEL_MESSAGES.stopped));
    expect(await count()).toBe(entries);
  });
});
