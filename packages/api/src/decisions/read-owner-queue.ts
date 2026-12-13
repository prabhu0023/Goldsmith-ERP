/**
 * Read Owner exception queue (EP-32-S1): the cards that wait on the owner, in one call. Blocking
 * ("nothing moves until you answer"): one card per mismatched parcel (stop time, then code), one
 * per open problem (raised time, then code), one for all open edits and one for all pending scrap.
 * Running late: one card for late leads and one for overdue jobs, taken from readLateLeads and
 * readOverdueJobs in the same transaction so the figures match their own screens. The counts follow
 * ownerDecisionCount (each mismatch and problem 1, each of the other four cards 1), so the rail
 * badge and `total` agree. Owner only (permission list); every query is scoped by the shop.
 */
import {
  type contract,
  editsCard,
  lateLeadsDetail,
  mismatchCard,
  type OperationResult,
  overdueJobsDetail,
  overdueJobsTitle,
  problemCard,
  scrapCard,
  shopDate,
} from '@goldsmith/shared';
import { readLateLeads } from '../leads/read-late-leads.js';
import { readOverdueJobs } from '../karigar-jobs/read-overdue-jobs.js';
import type { Handler } from '../pipeline/registry.js';
import { listMismatchedParcels, listOpenProblemRows, type OpenProblem, readOpenEdits, recentGapsByKarigar } from './queue-queries.js';
import { listPendingScrap } from './scrap-seam.js';
import { isMetalPoolEnabled } from '../settings/settings-store.js';

type Card = OperationResult<'readOwnerQueue'>['cards'][number];

/** Where "Open it" goes for a problem: the parcel to clear, the piece in stock, or the job's karigar (reading 2). */
function problemAction(p: OpenProblem): Card['action'] {
  if (p.targetKind === 'parcel') return { label: 'Open it', route: 'parcel-clear', params: { parcelId: p.targetId } };
  if (p.targetKind === 'piece') return { label: 'Open it', route: 'stock', params: { pieceId: p.targetId } };
  return { label: 'Open it', route: 'karigars', params: p.karigarCode ? { karigarId: p.karigarCode } : {} };
}

export const readOwnerQueue: Handler<typeof contract.readOwnerQueue> = async (tx, ctx) => {
  const { client } = tx;
  const now = ctx.at.getTime();
  const today = shopDate(now);

  const mismatched = await listMismatchedParcels(client, ctx.shop);
  const gaps = await recentGapsByKarigar(client, ctx.shop, [...new Set(mismatched.map((p) => p.karigarId))]);
  const problems = await listOpenProblemRows(client, ctx.shop);
  const edits = await readOpenEdits(client, ctx.shop);
  const scrap = await listPendingScrap(client, ctx.shop, ctx.at);
  const lateLeads = await readLateLeads(tx, ctx, {});
  const overdueJobs = await readOverdueJobs(tx, ctx, {});

  const blocking: Card[] = [];
  for (const p of mismatched) {
    const text = mismatchCard({
      parcelCode: p.code,
      karigarName: p.karigarName,
      gapUnits: p.gapUnits,
      pieces: p.pieces,
      measuredUnits: p.measuredUnits,
      expectedUnits: p.expectedUnits,
      stoppedAt: (p.stoppedAt ?? ctx.at).getTime(),
      recentGapsUnits: gaps.get(p.karigarId) ?? [],
    });
    blocking.push({
      key: p.code,
      kind: 'parcel_mismatch',
      block: 'blocking',
      ...text,
      action: { label: 'Open it', route: 'parcel-clear', params: { parcelId: p.code } },
      problemId: null,
    });
  }
  for (const p of problems) {
    const raisedAt = (p.raisedAt ?? ctx.at).getTime();
    const text = problemCard({
      raisedByName: p.raisedByName ?? 'Someone',
      raisedByRole: p.raisedByRole ?? 'staff',
      targetKind: p.targetKind,
      targetId: p.targetId,
      text: p.text,
      raisedAt,
      dueToday: p.agreedDate !== null && shopDate(p.agreedDate.getTime()) === today,
    });
    blocking.push({ key: p.code, kind: 'problem', block: 'blocking', ...text, action: problemAction(p), problemId: p.code });
  }
  if (edits.total > 0) {
    blocking.push({
      key: 'edits',
      kind: 'edits',
      block: 'blocking',
      ...editsCard(edits.total, edits.named),
      action: { label: 'Read them', route: 'edit-apply', params: {} },
      problemId: null,
    });
  }
  if (scrap.total > 0) {
    blocking.push({
      key: 'scrap',
      kind: 'scrap',
      block: 'blocking',
      ...scrapCard(scrap.total, scrap.named, await isMetalPoolEnabled(tx.client, ctx.shop)),
      action: { label: 'Decide', route: 'scrap-decision', params: {} },
      problemId: null,
    });
  }

  const late: Card[] = [];
  if (lateLeads.count > 0) {
    late.push({
      key: 'late_leads',
      kind: 'late_leads',
      block: 'late',
      title: lateLeads.sentence ?? `${lateLeads.count} leads nobody has opened`,
      detail: lateLeadsDetail(lateLeads.items),
      note: null,
      action: { label: 'See leads', route: 'leads', params: {} },
      problemId: null,
    });
  }
  if (overdueJobs.count > 0) {
    late.push({
      key: 'overdue_jobs',
      kind: 'overdue_jobs',
      block: 'late',
      title: overdueJobsTitle(overdueJobs.count),
      detail: overdueJobsDetail(overdueJobs.jobs.map((j) => ({ karigarName: j.karigar.name, overdueDays: j.overdueDays, reminded: j.reminded }))),
      note: null,
      action: { label: 'See tracker', route: 'job-tracker', params: {} },
      problemId: null,
    });
  }

  return { ok: true, cards: [...blocking, ...late], blockingCount: blocking.length, lateCount: late.length, total: blocking.length + late.length };
};
