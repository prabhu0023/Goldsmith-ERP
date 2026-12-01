/**
 * The server-side check for one weighing (EP-14-S11 AC4, FR-14-14), for EP-21 to call when it
 * saves a weighing: the scale must be registered and active, and a weight above its capacity gets
 * the warning sentence, read from the registry. The warning never refuses the save.
 */
import { capacityWarningUnits, SCALE_MESSAGES } from '@goldsmith/shared';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { OperationCtx } from '../pipeline/registry.js';
import { loadScalesByCode } from './scale-store.js';

export interface WeighingScaleCheck {
  /** scales.id, for the weighing row's scale_id. */
  scaleUuid: string;
  readabilityUnits: number;
  warning: string | null;
}

export async function checkWeighingScale(
  tx: Tx,
  ctx: OperationCtx,
  scaleCode: string,
  grossUnits: number,
): Promise<WeighingScaleCheck> {
  const scale = (await loadScalesByCode(tx, ctx, [scaleCode])).get(scaleCode);
  if (scale?.status !== 'active') throw new ValidationError('scaleId', SCALE_MESSAGES.unknownScale);
  return {
    scaleUuid: scale.id,
    readabilityUnits: scale.readability_units,
    warning: capacityWarningUnits({ name: scale.name, capacityUnits: scale.capacity_units }, grossUnits),
  };
}
