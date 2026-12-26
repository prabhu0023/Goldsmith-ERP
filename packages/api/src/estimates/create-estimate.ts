/**
 * Create Estimate: a touch-based estimate of in-stock pieces for an existing customer, in one
 * transaction. Order: refuse an empty list and a blank customer; the owner or a sales-team staff
 * member only; lock the customer (active, never created here); resolve the tags (each once,
 * case-insensitive, in the order entered) and lock the pieces for share in tag order; refuse the
 * first piece that is not in stock; read each piece's purity (by purity_id, else by label), category,
 * HUID and stone rows; read the customer's add-ons and stone rates; refuse once, naming every used
 * stone type the customer has no rate for; build the lines in shared (a category with no figure, or
 * no category, gives add-on 0 with source 'none'); store the estimate (EST-<year>-NNN, pending) and
 * its lines with every figure as a snapshot and write estimate_created. Any refusal writes nothing.
 * The audit entry holds codes, tags and the fine gold total only, no customer name or phone.
 */
import {
  buildEstimateLine,
  type contract,
  DomainError,
  ESTIMATE_MESSAGES,
  type EstimateStoneFact,
  estimateCodePrefix,
  estimateTotals,
  missingStoneRates,
  shopDate,
  TEAM_MESSAGES,
  unitsToGrams,
} from '@goldsmith/shared';
import { appendAudit } from '../audit/audit-writer.js';
import { loadCustomerForUpdate } from '../customers/customer-store.js';
import { loadCustomerTerms } from '../customers/customer-terms-store.js';
import { nextCode } from '../db/codes.js';
import { insertScoped } from '../db/shop-context.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { mayActAs } from '../users/team-access.js';

interface LockedPiece {
  id: string;
  tag_no: string;
  name: string;
  status: string;
  huid: string | null;
  purity: string | null;
  gross_units: string;
  stone_units: string;
  category_id: string | null;
  category_name: string | null;
  fineness: number | null;
  purity_label: string | null;
}

export const createEstimate: Handler<typeof contract.createEstimate> = async (tx, ctx, input) => {
  if (input.tagNos.length === 0) throw new DomainError(ESTIMATE_MESSAGES.noPieces);
  const customerCode = input.customerId.trim();
  if (customerCode === '') throw new DomainError(ESTIMATE_MESSAGES.pickCustomer);
  const shopId = ctx.shop.shopId;
  if (!(await mayActAs(tx.client, shopId, ctx.by.id, 'sales'))) throw new DomainError(TEAM_MESSAGES.estimateSales);
  const customer = await loadCustomerForUpdate(tx, ctx.shop, customerCode);
  // Each tag once, in the order it was entered; matched ignoring case.
  const entered: string[] = [];
  const seen = new Set<string>();
  for (const tag of input.tagNos) {
    const key = tag.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    entered.push(tag);
  }
  const { rows: locked } = await tx.client.query<LockedPiece>(
    `select p.id, p.tag_no, p.name, p.status, p.huid, p.purity, p.gross_units::text as gross_units, p.stone_units::text as stone_units,
            p.category_id, c.name as category_name, pu.fineness, pu.label as purity_label
       from pieces p
       left join categories c on c.shop_id = p.shop_id and c.id = p.category_id
       left join lateral (
         select u.fineness, u.label from purities u
          where u.shop_id = p.shop_id and ((p.purity_id is not null and u.id = p.purity_id) or (p.purity_id is null and u.label = p.purity))
          order by u.sort_order, u.code limit 1
       ) pu on true
      where p.shop_id = $1 and upper(p.tag_no) = any($2::text[])
      order by p.tag_no
        for share of p`,
    [shopId, entered.map((t) => t.toUpperCase())],
  );
  const byUpper = new Map(locked.map((p) => [p.tag_no.toUpperCase(), p]));
  const pieces = entered.map((tag) => {
    const piece = byUpper.get(tag.toUpperCase());
    if (!piece) throw new NotFoundError('Piece', tag);
    return piece;
  });
  for (const piece of pieces) if (piece.status !== 'in_stock') throw new DomainError(ESTIMATE_MESSAGES.notInStock(piece.tag_no));
  for (const piece of pieces) if (piece.fineness === null) throw new DomainError(ESTIMATE_MESSAGES.noPurity(piece.tag_no));

  const { rows: inclusionRows } = await tx.client.query<{ piece_id: string; code: string; type_name: string; weight_units: string }>(
    `select i.piece_id, t.code, t.name as type_name, i.weight_units::text as weight_units
       from piece_inclusions i join inclusion_types t on t.shop_id = i.shop_id and t.id = i.inclusion_type_id
      where i.shop_id = $1 and i.piece_id = any($2::uuid[])
      order by i.piece_id, i.position`,
    [shopId, pieces.map((p) => p.id)],
  );
  const stonesOf = new Map<string, EstimateStoneFact[]>();
  for (const row of inclusionRows) {
    const list = stonesOf.get(row.piece_id) ?? [];
    list.push({ typeKey: row.code, type: row.type_name, weightUnits: Number(row.weight_units) });
    stonesOf.set(row.piece_id, list);
  }
  const terms = await loadCustomerTerms(tx.client, ctx.shop, customer.id);
  const addOnOf = new Map(terms.addOns.filter((a) => a.addonBp !== null).map((a) => [a.id, a.addonBp as number]));
  const rates = new Map(terms.stoneRates.filter((r) => r.ratePaise !== null).map((r) => [r.code, r.ratePaise as number]));
  const missing = missingStoneRates(
    pieces.flatMap((p) => stonesOf.get(p.id) ?? []),
    rates,
  );
  if (missing.length > 0) throw new DomainError(ESTIMATE_MESSAGES.missingRates(customer.name, missing));

  const lines = pieces.map((piece) => ({
    piece,
    figures: buildEstimateLine(
      {
        grossUnits: Number(piece.gross_units),
        stoneUnits: Number(piece.stone_units),
        fineness: piece.fineness as number,
        hasHuid: piece.huid !== null && piece.huid !== '',
        stones: stonesOf.get(piece.id) ?? [],
      },
      { addOnBp: piece.category_id === null ? null : (addOnOf.get(piece.category_id) ?? null), stoneRates: rates },
    ),
  }));
  const totals = estimateTotals(lines.map((l) => l.figures));
  const tagNos = pieces.map((p) => p.tag_no);
  const code = await nextCode(tx.client, ctx.shop, { table: 'estimates', prefix: estimateCodePrefix(shopDate(ctx.at.getTime())), pad: 3 });
  const estimate = await insertScoped<{ id: string }>(tx.client, ctx.shop, 'estimates', {
    code,
    customer_id: customer.id,
    note: input.note === undefined || input.note === '' ? null : input.note,
    created_by: ctx.by.id,
    created_at: ctx.at,
  });
  for (const [position, { piece, figures }] of lines.entries()) {
    await insertScoped(tx.client, ctx.shop, 'estimate_lines', {
      estimate_id: estimate.id,
      piece_id: piece.id,
      position,
      tag_no: piece.tag_no,
      name: piece.name,
      category_name: piece.category_name,
      huid: piece.huid === '' ? null : piece.huid,
      purity_label: piece.purity_label ?? piece.purity ?? '',
      gross_units: figures.grossUnits,
      stone_units: figures.stoneUnits,
      net_units: figures.netUnits,
      touch_bp: figures.touchBp,
      add_on_bp: figures.addOnBp,
      add_on_source: figures.addOnSource,
      charged_bp: figures.chargedBp,
      fine_units: figures.fineUnits,
      stones: JSON.stringify(figures.stones),
      stone_amount_paise: figures.stoneAmountPaise,
      hallmark_paise: figures.hallmarkPaise,
    });
  }
  await appendAudit(tx.client, {
    shopId,
    at: ctx.at,
    actor: { kind: 'user', ...ctx.by },
    kind: 'estimate_created',
    entityId: code,
    summary: `${code}: ${tagNos.length === 1 ? '1 piece' : `${tagNos.length} pieces`} for ${customer.code}, fine gold ${unitsToGrams(totals.fineUnits)} g`,
    detail: JSON.stringify({ tags: tagNos }),
    after: { customerId: customer.code, tags: tagNos, fineUnits: totals.fineUnits },
  });
  return { ok: true, id: code };
};
