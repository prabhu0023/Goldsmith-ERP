/**
 * Helpers for the piece-set tests: the production app (so the real handlers, the audit check and the
 * permission check run) with staff, an owner and a karigar, set types inserted by code, and
 * readers for the rows the set operations write.
 */
import type { StockOutHarness } from '../stock/stock-out-test-helpers.js';
import { startStockOutHarness } from '../stock/stock-out-test-helpers.js';
import { seedPiece } from '../stock/stock-test-helpers.js';

export type SetsHarness = StockOutHarness;

/** The harness with two active set types, SET-T-001 Bridal and SET-T-002 Festival, and a retired SET-T-003 Gift. */
export async function startSetsHarness(): Promise<SetsHarness> {
  const h = await startStockOutHarness();
  for (const [i, [name, status]] of [
    ['Bridal', 'active'],
    ['Festival', 'active'],
    ['Gift', 'retired'],
  ].entries()) {
    await h.pool.query(`insert into set_types (shop_id, code, name, status, sort_order) values ($1, $2, $3, $4, $5)`, [
      h.shop.shopId,
      `SET-T-${String(i + 1).padStart(3, '0')}`,
      name,
      status,
      i + 1,
    ]);
  }
  return h;
}

/** Make an empty open set as staff; returns its code. */
export async function makeSet(h: SetsHarness, name = 'Bridal necklace set', setTypeId = 'SET-T-001'): Promise<string> {
  const res = await h.call('createSet', { name, setTypeId }, { session: h.session });
  if (res.status !== 200) throw new Error(`createSet failed: ${JSON.stringify(res.body)}`);
  return res.body.id as string;
}

/** Seed in-stock pieces and put them in the set, in order; returns the set code. */
export async function setWith(h: SetsHarness, tags: string[], name?: string): Promise<string> {
  const code = await makeSet(h, name);
  for (const tag of tags) {
    await seedPiece(h, tag);
    const res = await h.call('addPieceToSet', { setId: code, tagNo: tag }, { session: h.session });
    if (res.status !== 200) throw new Error(`addPieceToSet ${tag} failed: ${JSON.stringify(res.body)}`);
  }
  return code;
}

export interface SetRowView {
  code: string;
  name: string;
  status: string;
  version: number;
  stock_out: string | null;
  tags: string[];
}

/** One set as stored, with its pieces in order. */
export async function setRow(h: SetsHarness, code: string): Promise<SetRowView | undefined> {
  const { rows } = await h.pool.query<SetRowView>(
    `select s.code, s.name, s.status, s.version, so.code as stock_out,
            coalesce(array_agg(p.tag_no order by sp.position) filter (where p.id is not null), '{}') as tags
       from piece_sets s
       left join stock_outs so on so.id = s.stock_out_id
       left join piece_set_pieces sp on sp.set_id = s.id
       left join pieces p on p.id = sp.piece_id
      where s.shop_id = $1 and s.code = $2
      group by s.id, so.code`,
    [h.shop.shopId, code],
  );
  return rows[0];
}

/** The audit entries of the given kinds, oldest first. */
export async function auditOf(h: SetsHarness, ...kinds: string[]) {
  const { rows } = await h.pool.query<{
    kind: string;
    entity_type: string;
    entity_id: string;
    reference: string | null;
    summary: string;
    actor_name: string;
    before_value: Record<string, unknown> | null;
    after_value: Record<string, unknown> | null;
  }>(
    `select kind, entity_type, entity_id, reference, summary, actor_name, before_value, after_value
       from audit_entries where shop_id = $1 and kind = any($2::text[]) order by at, id`,
    [h.shop.shopId, kinds],
  );
  return rows;
}

export async function stockOutCount(h: SetsHarness): Promise<number> {
  return Number((await h.pool.query('select count(*) from stock_outs where shop_id = $1', [h.shop.shopId])).rows[0].count);
}
