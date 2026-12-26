/**
 * Read Customer Terms (touch estimates): a customer's touch add-on per category and rate per stone
 * type, as text ("7.4", "500.00"), null where nothing is set. Every active category and stone type
 * is listed; a retired one only when the customer still holds a figure for it. An unknown, erased or
 * other shop's customer is not_found.
 */
import { type contract, rupeesText, touchText } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
import { loadActiveCustomer } from './customer-store.js';
import { loadCustomerTerms } from './customer-terms-store.js';
export const readCustomerTerms: Handler<typeof contract.readCustomerTerms> = async (tx, ctx, input) => {
  const customer = await loadActiveCustomer(tx.client, ctx.shop, input.customerId);
  const terms = await loadCustomerTerms(tx.client, ctx.shop, customer.id);
  return {
    ok: true,
    addOns: terms.addOns.map((r) => ({
      categoryId: r.code,
      name: r.name,
      addOn: r.addonBp === null ? null : touchText(r.addonBp),
      retired: r.retired,
    })),
    stoneRates: terms.stoneRates.map((r) => ({
      inclusionTypeId: r.code,
      name: r.name,
      ratePerGram: r.ratePaise === null ? null : rupeesText(r.ratePaise),
      retired: r.retired,
    })),
  };
};
