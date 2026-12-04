/**
 * Count Audience (EP-34-S2): how many opted-in customers a group or everyone reaches and how many
 * are skipped for not being opted in. Numbers only, never a name or a phone (S2 non-functional
 * checks). Reads nothing but the customers table, so it needs no audit entry.
 */
import type { contract } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
import { countAudiences } from './audience.js';

export const countAudience: Handler<typeof contract.countAudience> = async (tx, ctx, input) => {
  const audiences = await countAudiences(tx.client, ctx.shop);
  const selected = input.audience === undefined ? null : (audiences.find((a) => a.audience === input.audience) ?? null);
  return { ok: true, audiences, selected };
};
