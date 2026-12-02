/**
 * The stock test route (EP-22 two-browser check): `POST /api/dev/stock/transition { tagNo, to,
 * reason? }` moves one piece through Update Piece state, so a sale, a scrap, a stop or a clear can
 * be shown live before EP-26, EP-27 and EP-24 build their operations. Mounted only outside
 * production. It is not a contract operation and bypasses nothing: it needs a real session of a
 * staff member or the owner, runs the transition table, the version and the audit entry of the
 * transition module (operation `dev_transition`), and its events are published after the commit.
 */
import { PIECE_STATES } from '@goldsmith/shared';
import express, { type Router } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { loadShopContext } from '../db/shop-context.js';
import { type ErrorLog, ForbiddenError, UnauthenticatedError, ValidationError } from '../pipeline/api-errors.js';
import { runInTransaction } from '../pipeline/operation-transaction.js';
import type { OperationCtx } from '../pipeline/registry.js';
import type { Clock } from '../pipeline/server-clock.js';
import type { SessionResolver } from '../pipeline/session-resolver.js';
import { updatePieceState } from './update-piece-state.js';
export const DEV_STOCK_PATH = '/api/dev/stock/transition';
const bodySchema = z.object({
  tagNo: z.string().trim().min(1).max(64),
  to: z.enum(PIECE_STATES),
  reason: z.string().trim().max(500).optional(),
});
export interface DevStockDeps {
  pool?: pg.Pool;
  sessions: SessionResolver;
  clock: Clock;
  log: ErrorLog;
  maxBodyBytes: number;
}
export function createDevStockRouter({ pool, sessions, clock, log, maxBodyBytes }: DevStockDeps): Router {
  const router = express.Router();
  router.post(DEV_STOCK_PATH, express.json({ limit: maxBodyBytes }), async (req, res, next) => {
    try {
      const session = await sessions.resolve(req);
      if (!session) throw new UnauthenticatedError();
      if (session.role !== 'staff' && session.role !== 'owner') throw new ForbiddenError();
      const parsed = bodySchema.safeParse(req.body);
      if (!parsed.success) {
        const field = String(parsed.error.issues[0]?.path[0] ?? 'body');
        throw new ValidationError(field, 'Send { tagNo, to } with a piece state.');
      }
      const { tagNo, to, reason } = parsed.data;
      if (!pool) throw new Error('No database is configured (DATABASE_URL is not set)');
      const versions = await runInTransaction(
        pool,
        async (tx) => {
          const shop = await loadShopContext(tx.client, session.shopId);
          const ctx: OperationCtx = {
            by: { id: session.userId, name: session.name, role: session.role },
            at: clock.now(),
            shop,
            sessionId: session.sessionId,
          };
          return updatePieceState(tx, ctx, { tagNos: [tagNo], to, reason: reason || null, operation: 'dev_transition' });
        },
        log,
      );
      res.json({ ok: true, version: versions[tagNo] });
    } catch (err) {
      next(err);
    }
  });
  return router;
}
