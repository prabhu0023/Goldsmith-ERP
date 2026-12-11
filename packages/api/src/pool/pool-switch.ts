/**
 * The shop's metal pool switch (`metalPoolEnabled`, migration 20261209T1158). While it is off the
 * internal postings (issue on job send, return on cancel, recovery on scrap) are skipped and the
 * owner's own postings (opening, return, adjustment) are refused with one sentence. The reads
 * still answer, so entries posted while the pool was on stay visible to a direct call.
 */
import { DomainError, POOL_MESSAGES } from '@goldsmith/shared';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { OperationCtx } from '../pipeline/registry.js';
import { isMetalPoolEnabled } from '../settings/settings-store.js';

export function poolEnabled(tx: Tx, ctx: OperationCtx): Promise<boolean> {
  return isMetalPoolEnabled(tx.client, ctx.shop);
}

/** Refuse an owner posting while the pool is switched off. */
export async function assertPoolEnabled(tx: Tx, ctx: OperationCtx): Promise<void> {
  if (!(await poolEnabled(tx, ctx))) throw new DomainError(POOL_MESSAGES.switchedOff);
}
