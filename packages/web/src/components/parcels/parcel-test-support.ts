/**
 * Fixtures for the parcel screen tests (EP-21): BATCH-2026-044 as `readParcel` answers it, and a
 * query cache whose reads were answered before the screen renders. Tests only.
 */
import { defineQuery, createQueryClient } from '../../query/query-client';
import { fakeApi, fakeTimers, flush, ok } from '../../query/test-support';
import { referenceQuery, subTypeQuery } from '../reference/ReferencePicker';
import type { ParcelDetail, ParcelPiece } from './parcel-queries';
import { parcelQuery } from './parcel-queries';
import { myLastScaleQuery, scalesQuery } from './scale-queries';
export const KIND = { haram: 'CAT-001', choker: 'CAT-002', kada: 'CAT-003', pendant: 'CAT-004' } as const;
const entry = (id: string, name: string, sortOrder: number, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  status: 'active',
  sortOrder,
  version: 1,
  ...extra,
});
export const CATEGORIES = [
  entry(KIND.haram, 'Temple Haram', 1),
  entry(KIND.choker, 'Kundan Choker', 2),
  entry(KIND.kada, 'Polki Kada · pair', 3),
  entry(KIND.pendant, 'Meenakari Pendant', 4),
  entry('CAT-009', 'Vanki', 5),
];
export const SUB_TYPES = [
  { id: 'SUB-001', categoryId: KIND.choker, name: 'Light', status: 'active', sortOrder: 1, version: 1 },
  { id: 'SUB-002', categoryId: KIND.choker, name: 'Exclusive', status: 'active', sortOrder: 2, version: 1 },
  { id: 'SUB-003', categoryId: KIND.choker, name: 'Heavy', status: 'retired', sortOrder: 3, version: 1 },
  { id: 'SUB-004', categoryId: KIND.kada, name: 'Pair set', status: 'active', sortOrder: 1, version: 1 },
  { id: 'SUB-005', categoryId: KIND.choker, name: 'Kundan', status: 'active', sortOrder: 4, version: 1 },
];
export const PURITIES = [entry('PUR-002', '22K', 1, { label: '22K', fineness: 916 })];
export const STYLES = [entry('STY-001', 'Nakshi', 1), entry('STY-002', 'Kundan', 2)];
/** The stone slip types: two plain ones and the Kundan-only Real ruby, all weighed in grams. */
export const INCLUSION_TYPES = [
  entry('INC-001', 'Stones', 1, { unit: 'g', kundanOnly: false }),
  entry('INC-002', 'Pearls', 2, { unit: 'g', kundanOnly: false }),
  entry('INC-011', 'Real ruby', 3, { unit: 'g', kundanOnly: true }),
];
const scale = (id: string, name: string, readabilityUnits: number, capacityUnits: number) => ({
  id,
  name,
  readabilityUnits,
  readabilityG: '',
  capacityUnits,
  capacityG: '',
  status: 'active',
  counterKey: null,
  version: 1,
});
export const SCALES = [scale('SC-BENCH', 'Bench balance', 1, 6_000_000), scale('SC-PLAT', 'Platform scale', 100, 300_000_000)];
export function piece(itemNo: number, kindId: string, kind: string, over: Partial<ParcelPiece> = {}): ParcelPiece {
  return {
    tagNo: `TAG-${9100 + itemNo}`,
    itemNo,
    name: kind,
    kindId,
    kind,
    subTypeId: null,
    subType: null,
    purityId: 'PUR-002',
    styleId: null,
    collection: null,
    size: null,
    huid: null,
    stoneCount: null,
    grossG: '84.5000',
    stoneG: '6.1000',
    netG: '78.4000',
    scaleId: 'SC-BENCH',
    trayNo: null,
    taggedByName: 'Deepak Rao',
    taggedAt: '2026-10-01T10:00:00.000Z',
    checked: false,
    check: null,
    retag: null,
    photoFileIds: [],
    stones: [],
    waxG: null,
    note: null,
    version: 1,
    ...over,
    ...(over.checked && !over.check
      ? {
          check: {
            byName: 'Rajesh Verma',
            at: '2026-10-01T11:00:00.000Z',
            reweighG: over.grossG ?? '84.5000',
            scaleAgrees: true,
            hallmark: true,
            noHallmark: false,
            deductions: true,
          },
        }
      : {}),
  };
}
/** Seven pieces: three Temple Haram, two Kundan Choker, two Polki Kada · pair. */
export const SEVEN = [
  piece(1, KIND.haram, 'Temple Haram', { checked: true }),
  piece(2, KIND.haram, 'Temple Haram', { checked: true }),
  piece(3, KIND.haram, 'Temple Haram', { checked: true }),
  piece(4, KIND.choker, 'Kundan Choker'),
  piece(5, KIND.choker, 'Kundan Choker'),
  piece(6, KIND.kada, 'Polki Kada · pair'),
  piece(7, KIND.kada, 'Polki Kada · pair'),
];
/** BATCH-2026-044 from Mahesh Soni against MO-2026-118: 485.5000 / 38.2000 on the bench balance, 7 of 12 tagged. */
export function parcel044(over: Partial<ParcelDetail> = {}): ParcelDetail {
  const pieces = over.pieces ?? SEVEN;
  const tagged = (kindId: string) => pieces.filter((p) => p.kindId === kindId).length;
  const row = (kindId: string, kind: string, count: number) => ({ kindId, kind, count, tagged: tagged(kindId), left: count - tagged(kindId) });
  return {
    id: 'BATCH-2026-044',
    karigar: { id: 'KG-03', name: 'Mahesh Soni' },
    jobId: 'MO-2026-118',
    poRef: null,
    arrivedAt: '2026-09-30T10:00:00.000Z',
    stage: 2,
    status: 'open',
    resolution: null,
    recheckTagNo: null,
    weighings: [{ trayNo: 1, label: 'Whole parcel', scaleId: 'SC-BENCH', grossG: '485.5000', stoneG: '38.2000', netG: '447.3000' }],
    totals: { grossG: '485.5000', stoneG: '38.2000', netG: '447.3000' },
    manifest: [
      row(KIND.haram, 'Temple Haram', 4),
      row(KIND.choker, 'Kundan Choker', 4),
      row(KIND.kada, 'Polki Kada · pair', 2),
      row(KIND.pendant, 'Meenakari Pendant', 2),
    ],
    pieces,
    progress: { tagged: pieces.length, expected: 12, checked: pieces.filter((p) => p.checked).length },
    netSoFarG: '548.8000',
    tagWeight: null,
    version: 3,
    ...over,
  };
}
type Answer = ReturnType<typeof ok>;
/**
 * A cache with the scales, the reference lists, the karigar picker and (when given) the parcel
 * already read. `more` answers further operations.
 */
export async function parcelCache({
  parcel,
  more = {},
  withSlip = false,
}: { parcel?: ParcelDetail; more?: Record<string, (input: unknown) => Answer>; withSlip?: boolean } = {}) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  const lists: Record<string, unknown[]> = { categories: CATEGORIES, purities: PURITIES, styles: STYLES };
  if (withSlip) lists.inclusionTypes = INCLUSION_TYPES;
  fake.on('listScales', () => ok({ ok: true, items: SCALES, nextCursor: null, pageSize: 200 }));
  fake.on('listSubTypes', () => ok({ ok: true, entries: SUB_TYPES }));
  fake.on('readMyLastScale', () => ok({ ok: true, scaleId: null }));
  fake.on('listReference', (input) => ok({ ok: true, entries: lists[(input as { list: string }).list] ?? [] }));
  fake.on('listKarigarPicker', () =>
    ok({ ok: true, items: [{ id: 'KG-03', name: 'Mahesh Soni', specialties: [], wastageBp: 80 }], nextCursor: null, pageSize: 50 }),
  );
  if (parcel) fake.on('readParcel', () => ok({ ok: true, parcel }));
  for (const [op, handler] of Object.entries(more)) fake.on(op, handler);
  queries.subscribe(scalesQuery, () => {});
  queries.subscribe(myLastScaleQuery, () => {});
  queries.subscribe(subTypeQuery(), () => {});
  for (const list of ['categories', 'purities', 'styles'] as const) queries.subscribe(referenceQuery(list), () => {});
  if (withSlip) queries.subscribe(referenceQuery('inclusionTypes'), () => {});
  queries.subscribe(defineQuery({ op: 'listKarigarPicker', input: {} }), () => {});
  if (parcel) queries.subscribe(parcelQuery(parcel.id), () => {});
  await flush();
  return { queries, fake, clock };
}
/** The value of the input whose label text is `label`, from static markup. */
export function inputValue(html: string, label: string): string | undefined {
  const at = html.indexOf(`>${label}</span>`);
  if (at < 0) return undefined;
  return /<input[^>]*value="([^"]*)"/.exec(html.slice(at))?.[1];
}
