/**
 * The match ceiling from the registry (EP-14-S10): Σ ½ × readability of the scale on each
 * weighing, as a whole count of 0.00005 g half-steps (G10). `computeCeilingFor` is what EP-23
 * calls inside its own transaction; `computeCeiling` is the operation. The client never sends a
 * readability: only scale codes, read here from the registry.
 */
import { type RegistryCeiling, ceilingFromRegistry, type contract, SCALE_MESSAGES } from '@goldsmith/shared';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { Handler, OperationCtx } from '../pipeline/registry.js';
import { loadScalesByCode, toRegistryScale } from './scale-store.js';

export async function computeCeilingFor(
  tx: Tx,
  ctx: OperationCtx,
  weighings: readonly { scaleId: string }[],
): Promise<RegistryCeiling> {
  const scales = await loadScalesByCode(tx, ctx, [...new Set(weighings.map((w) => w.scaleId))]);
  const outcome = ceilingFromRegistry(weighings, [...scales.values()].map(toRegistryScale));
  if (!outcome.ok) throw new ValidationError(`weighings.${outcome.index}.scaleId`, SCALE_MESSAGES.unknownScale);
  return outcome.ceiling;
}

export const computeCeiling: Handler<typeof contract.computeCeiling> = async (tx, ctx, input) => ({
  ok: true,
  ceiling: await computeCeilingFor(tx, ctx, input.weighings),
});
