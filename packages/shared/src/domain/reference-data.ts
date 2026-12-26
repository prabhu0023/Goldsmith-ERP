/**
 * Reference data (EP-15): the five owner-maintained lists, their API codes, the prototype values
 * the dev seed loads, and the sentences a refused list value gets. A list entry crosses the
 * contract by its per-shop code ("PUR-002"), never by its words (EP-15-S4 AC5).
 */
export const REFERENCE_LISTS = ['categories', 'styles', 'purities', 'inclusionTypes', 'specialties', 'setTypes'] as const;
export type ReferenceList = (typeof REFERENCE_LISTS)[number];
/** The code prefix of each list's entries: CAT-001, STY-001, PUR-001, INC-001, SPC-001, SET-T-001. */
export const REFERENCE_CODE_PREFIX = {
  categories: 'CAT',
  styles: 'STY',
  purities: 'PUR',
  inclusionTypes: 'INC',
  specialties: 'SPC',
  // Not "SET": that is the prefix of a piece set's own code (SET-001).
  setTypes: 'SET-T',
} as const satisfies Record<ReferenceList, string>;
/** What one entry of each list is called in a sentence. */
export const REFERENCE_NOUN = {
  categories: 'category',
  styles: 'style',
  purities: 'purity',
  inclusionTypes: 'inclusion type',
  specialties: 'specialty',
  setTypes: 'set type',
} as const satisfies Record<ReferenceList, string>;
/**
 * The categories every shop starts with, in order, and the sub-types each one has (owner decision,
 * EP-15). Chettinad has none. The owner renames, adds and retires them in the lists afterwards.
 */
export const DEFAULT_PIECE_CATEGORIES = [
  { name: 'Chettinad', subTypes: [] },
  { name: 'Semi Nakas', subTypes: ['Light', 'Exclusive', 'Kundan'] },
  { name: 'E.F', subTypes: ['Light', 'Exclusive', 'Kundan'] },
  { name: 'Cash', subTypes: ['Light', 'Exclusive', 'Kundan'] },
  { name: 'Nakas', subTypes: ['Light', 'Exclusive', 'Kundan'] },
] as const;
/**
 * The eight categories touch estimates are priced by (owner decision), as a flat list. The shop's five
 * defaults above already hold three of them (Semi Nakas, Chettinad, Nakas); the rest are added after.
 */
export const ESTIMATE_CATEGORY_NAMES = [
  'Light weight semi Nakas',
  'Light weight semi Nakas with casting',
  'Semi Nakas',
  'Semi Nakas Special',
  'Semi Nakas With EF',
  'Chettinad',
  'Nakas',
  'Deep Nakas',
] as const;
/** The code prefix of a category's sub-types: SUB-001. */
export const SUB_TYPE_CODE_PREFIX = 'SUB';
/** The prototype purities in order (parcels/util.ts PURITIES); fineness in parts per thousand. */
export const PROTOTYPE_PURITIES = [
  { label: '24K', fineness: 999 },
  { label: '22K', fineness: 916 },
  { label: '18K', fineness: 750 },
  { label: '14K', fineness: 585 },
] as const;
/** The set types every shop starts with, in order; the owner renames, adds and retires them afterwards. */
export const DEFAULT_SET_TYPES = ['Bridal', 'Festival', 'Daily wear', 'Gift'] as const;
/** The prototype styles, also the specialties (OnboardKarigar.tsx SPECIALTIES). */
export const PROTOTYPE_STYLES = ['Chettinad', 'Temple', 'Kundan', 'Polki', 'Antique', 'Jadau', 'Meenakari'] as const;
/**
 * The stone types on the karigar's weight slip, in slip order, all weighed in grams; the three
 * the slip marks with a circled K (real emerald, uncut, real ruby) show only for Kundan pieces.
 * Kundan weight (the old tag's KW) is the last line, also Kundan only; migration 20261212T1100 adds it.
 * Dev and staging only: the shop's own list is the owner's (EP-15-S2). Migration 20261209T1200
 * gives the same list to shops that already exist.
 */
export const PROTOTYPE_INCLUSION_TYPES = [
  { name: 'Stones', unit: 'g', kundanOnly: false },
  { name: 'Pearls', unit: 'g', kundanOnly: false },
  { name: 'Beads', unit: 'g', kundanOnly: false },
  { name: 'Lab stones', unit: 'g', kundanOnly: false },
  { name: 'White stone / AD', unit: 'g', kundanOnly: false },
  { name: 'Coral', unit: 'g', kundanOnly: false },
  { name: 'Lab beads', unit: 'g', kundanOnly: false },
  { name: 'Special green / red', unit: 'g', kundanOnly: false },
  { name: 'Real emerald', unit: 'g', kundanOnly: true },
  { name: 'Uncut', unit: 'g', kundanOnly: true },
  { name: 'Real ruby', unit: 'g', kundanOnly: true },
  { name: 'Kundan weight', unit: 'g', kundanOnly: true },
] as const;
/** "22K (916)", as the purity picker shows it. */
export const purityOptionLabel = (label: string, fineness: number): string => `${label} (${fineness})`;
export const REFERENCE_MESSAGES = {
  /** "Pick a purity from the list." */
  unknown: (noun: string): string => `Pick a ${noun} from the list.`,
  /** "Antique is no longer on the style list." */
  retired: (name: string, noun: string): string => `${name} is no longer on the ${noun} list.`,
  styleForMake: 'Pick a style from the list before this item is made.',
  /** A tag saved with a sub-type that belongs to another category. */
  subTypeNotOfCategory: 'Pick a sub-type of the chosen category, or leave it empty.',
} as const;
/** The longest list entry name the owner may save. */
export const REFERENCE_NAME_MAX = 60;
/** Sentences for the owner's list maintenance (EP-15-S3); proposed wordings, FU-EP15-01. */
export const REFERENCE_ADMIN_MESSAGES = {
  /** "Give the category a name." */
  nameRequired: (noun: string): string => `Give the ${noun} a name.`,
  nameTooLong: (noun: string): string => `Keep the ${noun} name to ${REFERENCE_NAME_MAX} characters or fewer.`,
  /** "Temple Haram is already on the category list." (the stored spelling, whatever case was typed) */
  duplicate: (name: string, noun: string): string => `${name} is already on the ${noun} list.`,
  finenessRequired: 'Give the fineness in parts per thousand, a whole number from 1 to 999.',
  unitRequired: 'Say whether it is weighed in grams (g) or carats (ct).',
  /** The purity's fineness or the inclusion type's unit sent for a list that has none. */
  notForList: (field: string, noun: string): string => `A ${noun} has no ${field}.`,
  position: (count: number): string => `Pick a place from 1 to ${count}.`,
  /** "Light is already a sub-type of Nakas." (the stored spelling) */
  subTypeDuplicate: (name: string, category: string): string => `${name} is already a sub-type of ${category}.`,
} as const;
