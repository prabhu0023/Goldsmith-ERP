/**
 * Read Suggested gold (EP-19-S4): the hint under "Pure gold issued to …", qty × target gross ×
 * (10,000 + the karigar's allowance) ÷ 10,000, half up, in integer units. It changes nothing and
 * is never copied into the issued figure. An unknown or inactive karigar gets the EP-16 sentence.
 */
import { type contract, suggestedGoldUnits, unitsToGrams } from '@goldsmith/shared';
import { assertKarigarActive } from '../karigars/active-check.js';
import type { Handler } from '../pipeline/registry.js';

export const readSuggestedGold: Handler<typeof contract.readSuggestedGold> = async (tx, ctx, input) => {
  const karigar = await assertKarigarActive(tx, ctx.shop, input.karigarId);
  return {
    ok: true,
    suggestedG: unitsToGrams(suggestedGoldUnits(input.qty, input.targetGrossG, karigar.wastageBp)),
    targetG: unitsToGrams(suggestedGoldUnits(input.qty, input.targetGrossG, 0)),
    allowanceBp: karigar.wastageBp,
  };
};
