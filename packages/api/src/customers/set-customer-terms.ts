/**
 * Set Customer Terms (touch estimates): the owner or a finance-team staff member replaces a
 * customer's touch add-ons (signed basis points per category) and stone rates (paise per gram per
 * stone type) with the lists sent. A category or stone type left out loses its figure; the other
 * customers are never touched. Categories and stone types are resolved by list code: an unknown or
 * retired one is refused, except a retired one the customer already holds a figure for. The
 * customer row is locked, and one `customer_terms_changed` entry holds the figures before and after
 * as text (names of the lists, no customer name or phone). Sending the figures the customer already
 * has changes nothing and writes no entry.
 */
import {
  type contract,
  DomainError,
  parseRupees,
  parseTouchPoints,
  rupeesText,
  TEAM_MESSAGES,
  TOUCH_MESSAGES,
  touchText,
} from '@goldsmith/shared';
import { auditNoChange } from '../audit/audited-operation.js';
import { auditChange } from '../audit/audit-writer.js';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { resolveReference } from '../reference/reference-store.js';
import { mayActAs } from '../users/team-access.js';
import { loadCustomerForUpdate } from './customer-store.js';
import { loadCustomerTerms } from './customer-terms-store.js';
export const setCustomerTerms: Handler<typeof contract.setCustomerTerms> = async (tx, ctx, input) => {
  if (!(await mayActAs(tx.client, ctx.shop.shopId, ctx.by.id, 'finance'))) throw new DomainError(TEAM_MESSAGES.customerTermsFinance);
  const customer = await loadCustomerForUpdate(tx, ctx.shop, input.customerId);
  const held = await loadCustomerTerms(tx.client, ctx.shop, customer.id);
  const heldCategory = new Map(held.addOns.filter((r) => r.addonBp !== null).map((r) => [r.code, r.id]));
  const heldStoneType = new Map(held.stoneRates.filter((r) => r.ratePaise !== null).map((r) => [r.code, r.id]));
  const addOns = new Map<string, number>();
  for (const line of input.addOns) {
    const parsed = parseTouchPoints(line.addOn);
    if (!parsed.ok) throw new ValidationError('addOns', parsed.error);
    const id = await resolveReference(tx, ctx.shop, 'categories', line.categoryId, {
      field: 'addOns',
      existingId: heldCategory.get(line.categoryId),
    });
    if (addOns.has(id)) throw new ValidationError('addOns', TOUCH_MESSAGES.duplicateCategory);
    addOns.set(id, parsed.bp);
  }
  const stoneRates = new Map<string, number>();
  for (const line of input.stoneRates) {
    const parsed = parseRupees(line.ratePerGram);
    if (!parsed.ok) throw new ValidationError('stoneRates', parsed.error);
    const id = await resolveReference(tx, ctx.shop, 'inclusionTypes', line.inclusionTypeId, {
      field: 'stoneRates',
      existingId: heldStoneType.get(line.inclusionTypeId),
    });
    if (stoneRates.has(id)) throw new ValidationError('stoneRates', TOUCH_MESSAGES.duplicateStoneType);
    stoneRates.set(id, parsed.paise);
  }
  const beforeAddOns = held.addOns.filter((r) => r.addonBp !== null).map((r) => ({ category: r.name, addOn: touchText(r.addonBp as number) }));
  const beforeRates = held.stoneRates
    .filter((r) => r.ratePaise !== null)
    .map((r) => ({ stoneType: r.name, ratePerGram: rupeesText(r.ratePaise as number) }));
  // Every resolved entry is in `held` (active, or retired and held), so the names and the order come from it.
  const afterAddOns = held.addOns.filter((r) => addOns.has(r.id)).map((r) => ({ category: r.name, addOn: touchText(addOns.get(r.id) as number) }));
  const afterRates = held.stoneRates
    .filter((r) => stoneRates.has(r.id))
    .map((r) => ({ stoneType: r.name, ratePerGram: rupeesText(stoneRates.get(r.id) as number) }));
  if (JSON.stringify([beforeAddOns, beforeRates]) === JSON.stringify([afterAddOns, afterRates])) {
    auditNoChange(tx.client);
    return { ok: true };
  }
  await tx.client.query('delete from customer_category_addons where shop_id = $1 and customer_id = $2', [ctx.shop.shopId, customer.id]);
  await tx.client.query('delete from customer_stone_rates where shop_id = $1 and customer_id = $2', [ctx.shop.shopId, customer.id]);
  for (const [categoryId, bp] of addOns) {
    await tx.client.query(
      'insert into customer_category_addons (shop_id, customer_id, category_id, addon_bp) values ($1, $2, $3, $4)',
      [ctx.shop.shopId, customer.id, categoryId, bp],
    );
  }
  for (const [inclusionTypeId, paise] of stoneRates) {
    await tx.client.query(
      'insert into customer_stone_rates (shop_id, customer_id, inclusion_type_id, rate_paise) values ($1, $2, $3, $4)',
      [ctx.shop.shopId, customer.id, inclusionTypeId, paise],
    );
  }
  await auditChange(tx, ctx, {
    kind: 'customer_terms_changed',
    entityId: customer.code,
    summary: `Customer ${customer.code} touch figures and stone rates changed`,
    before: { addOns: beforeAddOns, stoneRates: beforeRates },
    after: { addOns: afterAddOns, stoneRates: afterRates },
  });
  return { ok: true };
};
