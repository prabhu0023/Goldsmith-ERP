/**
 * Reusable field schemas for the operation contract. Each gives the type and the runtime check
 * from one declaration.
 */
import { z } from 'zod';
import { caratsToThousandths } from '../domain/inclusions.js';
import { gramsToUnits } from '../domain/weights.js';

/**
 * Parse a gram string to units; `allowNegative` decides whether a leading "-" is accepted. A
 * `negativeMessage` of the field's own is a whole sentence, sent to the caller as it is.
 */
function gramsField(allowNegative: boolean, negativeMessage?: string) {
  return z.string().transform((text, ctx) => {
    const parsed = gramsToUnits(text);
    if (!parsed.ok) {
      ctx.addIssue({ code: 'custom', message: parsed.error });
      return z.NEVER;
    }
    if (!allowNegative && parsed.units < 0) {
      ctx.addIssue(
        negativeMessage === undefined
          ? { code: 'custom', message: 'Weight cannot be negative' }
          : { code: 'custom', message: negativeMessage, params: { sentence: true } },
      );
      return z.NEVER;
    }
    return parsed.units;
  });
}

/**
 * A weight sent as a decimal string of grams ("12.3456"). The handler receives integer units of
 * 0.0001 g. Zero is allowed; a negative value, more than four decimals, stray characters or a
 * JSON number are refused, never rounded. Every gross, stone or net weight uses this.
 */
export const weightG = gramsField(false);

/**
 * A signed weight ("-0.0400" -> -400 units) for a field that is a difference, never a stock
 * figure: a ledger delta or a gap between two weighings. Otherwise the same rules as `weightG`.
 * Only fields whose key ends in `DeltaG` or `GapG` may use it (the contract tests enforce this).
 */
export const signedWeightG = gramsField(true);
const nonNegativeWeights = new WeakSet<z.ZodType>();
/**
 * `weightG` with its own sentence for a negative value ("Gold issued cannot be negative.").
 * Otherwise the same rules: zero is allowed, more than four decimals is refused.
 */
export function nonNegativeWeightG(negativeMessage: string) {
  const schema = gramsField(false, negativeMessage);
  nonNegativeWeights.add(schema);
  return schema;
}
/** True for a schema made by `nonNegativeWeightG` (the contract tests accept it as a weight field). */
export const isNonNegativeWeightG = (schema: unknown): boolean =>
  typeof schema === 'object' && schema !== null && nonNegativeWeights.has(schema as z.ZodType);

/**
 * A carat figure sent as a decimal string ("3.100"). The handler receives integer thousandths of a
 * carat. More than three decimals, a sign, stray characters or a JSON number are refused, never
 * rounded (EP-15-S9). Only the inclusion rows use it.
 */
export const caratsField = z.string().transform((text, ctx) => {
  const parsed = caratsToThousandths(text);
  if (!parsed.ok) {
    ctx.addIssue({ code: 'custom', message: parsed.error });
    return z.NEVER;
  }
  return parsed.units;
});
/** Money socket: nullable rupees. No EP-03 operation uses it. */
export const moneyINR = z.number().nullable();

/** Result of a command that changes something and returns nothing else. */
export const okResult = z.object({ ok: z.literal(true) });

/** Result of a create: the new record's id. */
export const createdResult = z.object({ ok: z.literal(true), id: z.string() });

/** Paging fields for list operations. */
export const pageInput = {
  cursor: z.string().optional(),
  pageSize: z.number().int().min(1).optional(),
};

/** One page of a list result. `nextCursor` is null on the last page. */
export function pageResult<T extends z.ZodType>(item: T) {
  return z.object({
    ok: z.literal(true),
    items: z.array(item),
    nextCursor: z.string().nullable(),
    pageSize: z.number().int(),
  });
}
/** A list entry or design id, by its per-shop code; words ("Temple Haram") are refused (EP-15-S4 AC5). */
const codeOf = (prefix: string) =>
  z
    .string()
    .trim()
    .regex(new RegExp(`^${prefix}-[0-9]+$`), `Pick an entry from the list (an id like ${prefix}-001).`);
export const categoryCode = codeOf('CAT');
export const styleCode = codeOf('STY');
export const purityCode = codeOf('PUR');
export const inclusionTypeCode = codeOf('INC');
export const specialtyCode = codeOf('SPC');
export const subTypeCode = codeOf('SUB');
export const setTypeCode = codeOf('SET-T');
export const designCode = codeOf('DS');
