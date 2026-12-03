/**
 * Read Gold locations (EP-32-S9): where the gold is right now. Each figure comes from the handler
 * of its own screen, called in this transaction so none can drift from it: the floor from
 * readStockTotals, gold with karigars and the pool from readCustodySummary, past-date jobs from
 * readOverdueJobs, pieces out today from readStockOutToday. Grams are four-decimal strings from
 * integer sums; there is no amount, and no "metal lost this month" (S9 AC5).
 */
import type { contract } from '@goldsmith/shared';
import { readOverdueJobs } from '../karigar-jobs/read-overdue-jobs.js';
import type { Handler } from '../pipeline/registry.js';
import { readCustodySummary } from '../pool/read-custody-summary.js';
import { readStockOutToday } from '../stock/stock-out-reads.js';
import { readStockTotals } from '../stock/read-stock-totals.js';

export const readGoldLocations: Handler<typeof contract.readGoldLocations> = async (tx, ctx) => {
  const totals = await readStockTotals(tx, ctx, {});
  const custody = await readCustodySummary(tx, ctx, {});
  const overdue = await readOverdueJobs(tx, ctx, {});
  const out = await readStockOutToday(tx, ctx, {});
  return {
    ok: true,
    floor: { pieceCount: totals.inStockCount, pureGoldG: totals.pureGoldG },
    withKarigars: { goldG: custody.withKarigars.totalG, openJobs: custody.withKarigars.openJobs, pastDateJobs: overdue.count },
    pool: { balanceG: custody.poolG },
    outToday: { pieceCount: out.piecesOut, pureGoldG: out.pureGoldG },
  };
};
