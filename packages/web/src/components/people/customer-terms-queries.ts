import { type OperationResult, parseRupees, parseTouchPoints } from '@goldsmith/shared';
import { defineAction } from '../../query/action-controller';
import { defineQuery } from '../../query/query-client';
/**
 * The reads and the action of a customer's touch and stone terms. The add-on is typed in touch
 * points ("7.4", "-2.5") and the rate in rupees per gram ("500", "1250.50"); both cross the contract
 * as text. A blank row means no figure, so it is left out of the save (the server replaces the
 * customer's terms with what is sent).
 */
export type CustomerTerms = OperationResult<'readCustomerTerms'>;
/** One customer's terms; an empty id reads nothing. */
export const readCustomerTermsQuery = (customerId: string) =>
  defineQuery({ op: 'readCustomerTerms', input: { customerId }, enabled: customerId !== '' });
/** A save changes the terms and the customer record the drawer shows. */
export const setCustomerTermsAction = defineAction({
  op: 'setCustomerTerms',
  affects: () => [{ op: 'readCustomerTerms' }, { op: 'readCustomer' }],
});
/** What is typed in the terms section, by list code. */
export interface TermsForm {
  addOns: Record<string, string>;
  stoneRates: Record<string, string>;
}
/** The form filled from the server's figures: a missing figure is a blank box. */
export function termsFormFrom(terms: CustomerTerms): TermsForm {
  return {
    addOns: Object.fromEntries(terms.addOns.map((a) => [a.categoryId, a.addOn ?? ''])),
    stoneRates: Object.fromEntries(terms.stoneRates.map((r) => [r.inclusionTypeId, r.ratePerGram ?? ''])),
  };
}
export type TermsErrors = { addOns: Record<string, string>; stoneRates: Record<string, string> };
/** The sentence for every box that is typed but not a figure; empty objects when all is well. */
export function termsFormErrors(form: TermsForm): TermsErrors {
  const errors: TermsErrors = { addOns: {}, stoneRates: {} };
  for (const [code, text] of Object.entries(form.addOns)) {
    const parsed = text.trim() === '' ? null : parseTouchPoints(text);
    if (parsed && !parsed.ok) errors.addOns[code] = parsed.error;
  }
  for (const [code, text] of Object.entries(form.stoneRates)) {
    const parsed = text.trim() === '' ? null : parseRupees(text);
    if (parsed && !parsed.ok) errors.stoneRates[code] = parsed.error;
  }
  return errors;
}
export const hasTermsErrors = (errors: TermsErrors): boolean =>
  Object.keys(errors.addOns).length > 0 || Object.keys(errors.stoneRates).length > 0;
/** The setCustomerTerms input: only the boxes with something typed. */
export function termsInput(customerId: string, form: TermsForm) {
  return {
    customerId,
    addOns: Object.entries(form.addOns)
      .filter(([, text]) => text.trim() !== '')
      .map(([categoryId, addOn]) => ({ categoryId, addOn: addOn.trim() })),
    stoneRates: Object.entries(form.stoneRates)
      .filter(([, text]) => text.trim() !== '')
      .map(([inclusionTypeId, ratePerGram]) => ({ inclusionTypeId, ratePerGram: ratePerGram.trim() })),
  };
}
