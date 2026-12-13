/**
 * The demo data meets the owner's five piece categories only. The web prototype's eleven kinds
 * ("Kundan Choker", "Kasu Mala", ...) are not seeded as categories: every seeded piece and manifest
 * row is moved to one of Chettinad, Semi Nakas, E.F, Cash or Nakas, and a piece gets a sub-type where
 * its category has some. The piece names ("Chettinad Temple Haram") keep their wording.
 */
import { type AppState, DEFAULT_PIECE_CATEGORIES } from '@goldsmith/shared';

interface DemoCategory {
  category: string;
  subType: string | null;
}

/** Prototype kind -> the default category and sub-type the demo piece is filed under. */
const DEMO_CATEGORY_OF_KIND: Readonly<Record<string, DemoCategory>> = {
  'Chettinad Temple Haram': { category: 'Chettinad', subType: null },
  'Temple Haram': { category: 'Nakas', subType: 'Exclusive' },
  'Temple Nakshi Ring': { category: 'Nakas', subType: 'Light' },
  'Kundan Choker': { category: 'Nakas', subType: 'Kundan' },
  'Polki Kada': { category: 'Semi Nakas', subType: 'Exclusive' },
  'Jadau Emerald Ring': { category: 'Semi Nakas', subType: 'Kundan' },
  'Meenakari Pendant': { category: 'E.F', subType: 'Light' },
  'Meenakari Bangle': { category: 'E.F', subType: 'Exclusive' },
  'Peacock Ruby Pendant': { category: 'E.F', subType: 'Kundan' },
  'Kasu Mala': { category: 'Cash', subType: 'Light' },
  'Antique Jhumka': { category: 'Cash', subType: 'Exclusive' },
};

/** The demo category and sub-type for a prototype kind; null when the kind is not one of the eleven. */
export function demoCategoryOf(kind: string): DemoCategory | null {
  return DEMO_CATEGORY_OF_KIND[kind] ?? null;
}

/**
 * The state with every piece and manifest row filed under the default categories, and the sub-type
 * name of each piece by tag. Manifest rows of one parcel that land on the same category become one
 * row (the first row's code, the counts added), so a parcel's total and its per-category counts
 * still agree with the pieces tagged against it.
 */
export function withDemoCategories(state: AppState): { state: AppState; subTypeOfPiece: Map<string, string> } {
  const defaults = new Map<string, Set<string>>(DEFAULT_PIECE_CATEGORIES.map((c) => [c.name, new Set<string>(c.subTypes)]));
  for (const [kind, { category, subType }] of Object.entries(DEMO_CATEGORY_OF_KIND)) {
    const subTypes = defaults.get(category);
    if (!subTypes || (subType !== null && !subTypes.has(subType))) throw new Error(`Demo kind ${kind} maps to ${category} / ${subType}, which is not a default`);
  }
  const subTypeOfPiece = new Map<string, string>();
  const pieces = state.pieces.map((p) => {
    const demo = demoCategoryOf(p.kind);
    if (!demo) return p;
    if (demo.subType) subTypeOfPiece.set(p.id, demo.subType);
    return { ...p, kind: demo.category };
  });
  const parcels = state.parcels.map((pc) => {
    const manifest: typeof pc.manifest = [];
    for (const m of pc.manifest) {
      const kind = demoCategoryOf(m.kind)?.category ?? m.kind;
      const same = manifest.find((row) => row.kind === kind);
      if (same) same.count += m.count;
      else manifest.push({ ...m, kind });
    }
    return { ...pc, manifest };
  });
  return { state: { ...state, pieces, parcels }, subTypeOfPiece };
}
