/**
 * Read Edit proposal (EP-25-S4 AC1, AC4): one proposal with its old and new values, the change
 * and net gold from integer units, the proposer and the reason. The owner reads any; staff read
 * only their own, and anyone else's answers not_found, as an unknown code does.
 */
import type { contract } from '@goldsmith/shared';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { readEditItem, withoutProposerId } from './edit-store.js';
export const readEditProposal: Handler<typeof contract.readEditProposal> = async (tx, ctx, input) => {
  const item = await readEditItem(tx.client, ctx.shop, input.editId);
  if (!item || (ctx.by.role !== 'owner' && item.proposedById !== ctx.by.id)) throw new NotFoundError('Edit', input.editId);
  return { ok: true, edit: withoutProposerId(item) };
};
