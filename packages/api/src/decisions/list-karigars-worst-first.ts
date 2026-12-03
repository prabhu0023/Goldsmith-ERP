/**
 * List Karigars worst first (EP-32-S10): the active karigars over their wastage allowance, worst
 * first (loss minus allowance in basis points, the `compareDirectory` rule of the karigar
 * directory), and the active karigars inside it. A karigar with no finished job has no measured
 * loss: in neither list, counted in `unmeasured`. A deactivated karigar is not listed. `total` is
 * every karigar. The figures are the EP-16 scorecard's (`loadScorecards`); days late is its whole
 * days (FU-EP32-03); there is no rating (the formula is open, G4) and no money.
 */
import type { contract } from '@goldsmith/shared';
import { compareDirectory } from '../karigars/list-karigars.js';
import { loadScorecards } from '../karigars/scorecard.js';
import type { Handler } from '../pipeline/registry.js';

interface KarigarRow {
  id: string;
  code: string;
  name: string;
  wastage_bp: number;
  status: 'active' | 'deactivated';
  specialties: string[];
}

/** compareDirectory reads only these four fields of the directory item. */
type DirectoryItem = Parameters<typeof compareDirectory>[0];
interface Entry {
  row: KarigarRow;
  openJobs: number;
  metalLossBp: number;
  daysLate: number;
}
const asDirectoryItem = (e: Entry): DirectoryItem =>
  ({ id: e.row.code, status: e.row.status, metalLossBp: e.metalLossBp, wastageBp: e.row.wastage_bp }) as DirectoryItem;
const byWorst = (a: Entry, b: Entry): number => compareDirectory(asDirectoryItem(a), asDirectoryItem(b));

export const listKarigarsWorstFirst: Handler<typeof contract.listKarigarsWorstFirst> = async (tx, ctx) => {
  const { rows } = await tx.client.query<KarigarRow>(
    `select k.id, k.code, k.name, k.wastage_bp, k.status,
            coalesce((select array_agg(s.specialty order by s.position) from karigar_specialties s
                       where s.karigar_id = k.id), '{}') as specialties
       from karigars k where k.shop_id = $1`,
    [ctx.shop.shopId],
  );
  const cards = await loadScorecards(
    tx.client,
    ctx.shop,
    rows.map((r) => r.id),
  );
  const over: Entry[] = [];
  const inside: Entry[] = [];
  let unmeasured = 0;
  for (const row of rows) {
    if (row.status !== 'active') continue;
    const card = cards.get(row.id);
    if (!card || card.metalLossBp === null) {
      unmeasured += 1;
      continue;
    }
    const entry: Entry = { row, openJobs: card.openJobs, metalLossBp: card.metalLossBp, daysLate: card.daysLate };
    (card.metalLossBp > row.wastage_bp ? over : inside).push(entry);
  }
  return {
    ok: true,
    total: rows.length,
    unmeasured,
    over: over.sort(byWorst).map((e) => ({
      id: e.row.code,
      name: e.row.name,
      specialties: e.row.specialties,
      openJobs: e.openJobs,
      metalLossBp: e.metalLossBp,
      wastageBp: e.row.wastage_bp,
      daysLate: e.daysLate,
    })),
    inside: inside.sort(byWorst).map((e) => ({ id: e.row.code, name: e.row.name })),
  };
};
