/**
 * List Reference (EP-15-S1 AC6): one list's entries for a picker. Active entries come in the
 * owner's sort order; `includeRetired` adds the retired ones with their status (a form needs the
 * retired current value for its label, S5 AC3). An entry's `id` is its code.
 *
 * A karigar reads only the words on their own jobs (EP-05-S3): the categories, styles and
 * purities on order copies given to their karigar record, and the specialties on that record.
 * No inclusion type is on a job yet, so that list is empty for them.
 */
import type { contract, ReferenceList } from '@goldsmith/shared';
import { callerKarigarId } from '../auth/karigar-scope.js';
import type { Handler } from '../pipeline/registry.js';
import { LIST_TABLES } from './reference-store.js';
interface EntryRow {
  code: string;
  name: string;
  status: 'active' | 'retired';
  sort_order: number;
  version: number;
  label?: string;
  fineness?: number;
  unit?: 'g' | 'ct';
  kundan_only?: boolean;
}
/** The SQL that limits a karigar to the entries on own jobs; `$2` is the karigar's id. Null: none. */
const KARIGAR_SCOPE: Record<ReferenceList, string | null> = {
  categories: 'e.id in (select category_id from order_copies where shop_id = $1 and karigar_id = $2)',
  styles: 'e.id in (select style_id from order_copies where shop_id = $1 and karigar_id = $2)',
  purities: 'e.id in (select purity_id from order_copies where shop_id = $1 and karigar_id = $2)',
  specialties: 'e.id in (select specialty_id from karigar_specialties where shop_id = $1 and karigar_id = $2)',
  inclusionTypes: null,
  // A set type is on a set, which a karigar never sees.
  setTypes: null,
};
const EXTRA_COLUMNS: Record<ReferenceList, string> = {
  categories: '',
  styles: '',
  purities: ', e.label, e.fineness',
  inclusionTypes: ', e.unit, e.kundan_only',
  specialties: '',
  setTypes: '',
};
export const listReference: Handler<typeof contract.listReference> = async (tx, ctx, input) => {
  const { table } = LIST_TABLES[input.list];
  const params: unknown[] = [ctx.shop.shopId];
  const where = ['e.shop_id = $1'];
  if (ctx.by.role === 'karigar') {
    const scope = KARIGAR_SCOPE[input.list];
    const karigarId = await callerKarigarId(tx, ctx);
    if (scope === null || karigarId === null) return { ok: true, entries: [] };
    params.push(karigarId);
    where.push(scope);
  }
  if (!input.includeRetired) where.push(`e.status = 'active'`);
  const { rows } = await tx.client.query<EntryRow>(
    `select e.code, e.name, e.status, e.sort_order, e.version${EXTRA_COLUMNS[input.list]}
       from ${table} e
      where ${where.join(' and ')}
      order by e.sort_order, e.code`,
    params,
  );
  const entries = rows.map((r) => ({
    id: r.code,
    name: r.name,
    status: r.status,
    sortOrder: r.sort_order,
    version: r.version,
    ...(input.list === 'purities' ? { label: r.label, fineness: r.fineness } : {}),
    ...(input.list === 'inclusionTypes' ? { unit: r.unit, kundanOnly: r.kundan_only === true } : {}),
  }));
  return { ok: true, entries };
};
