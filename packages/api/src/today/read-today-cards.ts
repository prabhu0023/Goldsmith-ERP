/**
 * Read Today cards (EP-31-S1, S2, S4, S5, S6): the shop's "needs you now" list, built from three
 * statements with the shared card builders, capped (3 lead cards and one "more leads" card),
 * ranked by the shared tier order and returned without the internal `since`. Staff and owner get
 * the same cards; a karigar is refused by the permission list before this runs.
 */
import {
  type contract,
  jobProblemCard,
  LEAD_CARD_CAP,
  LEAD_CARD_WINDOW_HOURS,
  leadSla,
  leadSlaCard,
  moreLeadsCard,
  openParcelCard,
  parcelMismatchCard,
  parcelProblemCard,
  pieceProblemCard,
  type RankableCard,
  rankTodayCards,
  type TodayCardBody,
} from '@goldsmith/shared';
import { leadSlaSettings } from '../leads/lead-store.js';
import type { Handler } from '../pipeline/registry.js';
import { todayLeads, todayParcels, todayProblems } from './card-queries.js';
type Built = RankableCard & TodayCardBody;
export const readTodayCards: Handler<typeof contract.readTodayCards> = async (tx, ctx) => {
  const shopId = ctx.shop.shopId;
  const now = ctx.at.getTime();
  const parcels = await todayParcels(tx.client, shopId);
  const problems = await todayProblems(tx.client, shopId);
  const leads = await todayLeads(tx.client, shopId);
  const sla = await leadSlaSettings(tx.client, ctx.shop);
  const built: Built[] = [];
  for (const p of parcels) {
    const arrivedAt = p.arrived_at?.getTime() ?? now;
    const common = { code: p.code, karigarName: p.karigar_name };
    if (p.status === 'stopped') {
      const stoppedAt = p.stopped_at?.getTime() ?? null;
      const body = p.has_problem
        ? parcelProblemCard(common)
        : p.verdict === 'mismatch'
          ? parcelMismatchCard({ ...common, gapNetUnits: Number(p.gap_net_units ?? 0), pieceCount: p.held_back, stoppedAt }, now)
          : null;
      if (body) built.push({ ...body, key: p.code, since: stoppedAt ?? arrivedAt });
      continue;
    }
    const body = openParcelCard({ ...common, weighings: p.weighings, tagged: p.tagged, expected: p.expected, arrivedAt }, now);
    built.push({ ...body, key: p.code, since: arrivedAt });
  }
  for (const pr of problems) {
    const input = { targetId: pr.target_id, text: (pr.text ?? '').trim(), raisedByName: pr.raised_by_name };
    const body = pr.target_kind === 'job' ? jobProblemCard(input) : pieceProblemCard(input);
    built.push({ ...body, key: pr.code, since: pr.raised_at.getTime() });
  }
  const due = leads
    .map((l) => ({ l, s: leadSla({ arrivedAt: l.arrived_at.getTime(), state: l.state }, now, sla) }))
    .filter(({ s }) => s.phase === 'late' || (s.phase === 'running' && s.leftH <= LEAD_CARD_WINDOW_HOURS))
    .sort((a, b) => a.l.arrived_at.getTime() - b.l.arrived_at.getTime() || (a.l.code < b.l.code ? -1 : 1));
  for (const { l, s } of due.slice(0, LEAD_CARD_CAP)) {
    const arrivedAt = l.arrived_at.getTime();
    const body = leadSlaCard(
      {
        code: l.code,
        customerName: l.customer_name ?? 'A customer',
        title: l.title ?? l.code,
        state: l.state,
        arrivedAt,
        late: s.phase === 'late',
        slaHours: sla.leadSlaHours,
      },
      now,
    );
    built.push({ ...body, key: l.code, since: arrivedAt });
  }
  if (due.length > LEAD_CARD_CAP) built.push({ ...moreLeadsCard(due.length - LEAD_CARD_CAP), key: 'more-leads', since: 0 });
  const cards = rankTodayCards(built).map(({ key, kind, tone, title, detail, action }) => ({ key, kind, tone, title, detail, action }));
  return { ok: true, cards };
};
