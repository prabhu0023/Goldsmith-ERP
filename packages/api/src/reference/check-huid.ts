/**
 * Check HUID (EP-15-S8): the same check a tag save runs, for the form to ask before saving. The
 * HUID comes back trimmed and upper-cased, or null when empty (a HUID is not required).
 */
import type { contract } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
import { assertHuidFree } from './tag-checks.js';
export const checkHuid: Handler<typeof contract.checkHuid> = async (tx, ctx, input) => ({
  ok: true,
  huid: await assertHuidFree(tx, ctx.shop, input.huid, input.tagNo),
});
