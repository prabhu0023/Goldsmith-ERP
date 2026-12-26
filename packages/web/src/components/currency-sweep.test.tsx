/**
 * EP-40-S10: with the pricing flag off no screen shows a currency. Every id of CLIENT_ROUTE_IDS is
 * rendered for the owner, staff and a karigar, with the settings cache holding the answer the
 * server gives (`pricingEnabled: false`), so a new route joins the sweep without editing it. A
 * static render shows the loading state of a screen whose data is not seeded, so the source guard
 * carries the rule that nothing but ValueSlot prints a currency (BR-40-8).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { PrototypeStoreProvider } from '@prototype';
import { CLIENT_ROUTE_IDS, type ClientRouteId, SETTING_DEFAULTS, type RoleId } from '@goldsmith/shared';
import { describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '../query/query-client';
import { fakeApi, fakeTimers, flush, ok } from '../query/test-support';
import { describeLeak, findCurrency } from '../test-support/currency';
import { renderAs } from '../test-support/render-as';
import { ValueSlot } from './ui/ValueSlot';
import { screenFor } from './registry';
import { settingsQuery } from './settings/settings-queries';
/** The route parameters a screen reads from the open route (the `path` of renderAs only names a route). */
const params = vi.hoisted(() => ({ current: undefined as Record<string, string> | undefined }));
vi.mock('../shell/navigation', async (importOriginal) => {
  const real = await importOriginal<typeof import('../shell/navigation')>();
  const withParams = <T extends { route: { params?: Record<string, string> } } | null>(value: T): T =>
    value === null ? value : { ...value, route: { ...value.route, params: params.current } };
  return {
    ...real,
    useNavigation: () => withParams(real.useNavigation()),
    useOptionalNavigation: () => withParams(real.useOptionalNavigation()),
  };
});
/** Parameters for the routes that need them; a route missing here renders with none. */
const SAMPLE_PARAMS: Partial<Record<ClientRouteId, Record<string, string>>> = {
  leads: { leadId: 'LD-2026-301' },
  'lead-review': { leadId: 'LD-2026-301' },
  'lead-convert': { leadId: 'LD-2026-301', sent: 'MO-2026-118' },
  'order-copy': { designId: 'DS-001', lineNo: '1' },
  'stock-out': { pieceId: 'TAG-8841', leadId: 'LD-2026-208', tags: 'TAG-8841' },
  'on-approval': { approvalId: 'APR-2026-001' },
  'approval-new': { approvalId: 'APR-2026-001' },
  'approval-memo': { approvalId: 'APR-2026-001' },
  'approval-print': { approvalId: 'APR-2026-001' },
  'estimate-view': { estimateId: 'EST-2026-001' },
  'estimate-print': { estimateId: 'EST-2026-001' },
  'edit-propose': { pieceId: 'TAG-8841' },
  'edit-apply': { editId: 'ED-2026-001' },
  'scrap-decision': { requestId: 'SR-102' },
  'parcel-arrival': { parcelId: 'BATCH-2026-044' },
  'parcel-tag': { parcelId: 'BATCH-2026-044', pieceId: 'TAG-8841' },
  'parcel-qc': { parcelId: 'BATCH-2026-044', pieceId: 'TAG-8841' },
  'parcel-match': { parcelId: 'BATCH-2026-044' },
  'parcel-clear': { parcelId: 'BATCH-2026-044' },
  customers: { customerId: 'CU-001' },
  karigars: { karigarId: 'KG-01' },
};
const IDENTITIES: ReadonlyArray<{ name: string; role: RoleId }> = [
  { name: 'Sanjay Seth', role: 'owner' },
  { name: 'Rajesh Verma', role: 'staff' },
  { name: 'Lakshmi Devi', role: 'karigar' },
];
/** A cache whose settings read answered once, as Read Settings answers, with pricing on or off. */
async function settingsCache(pricingEnabled: boolean) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  fake.on('readSettings', () =>
    ok({
      ok: true,
      settings: { ...SETTING_DEFAULTS, pricingEnabled },
      leadSlaCounting: 'clock_hours',
      version: 1,
      updatedAt: null,
      updatedBy: null,
      location: { name: 'Main shop' },
    }),
  );
  queries.subscribe(settingsQuery, () => {});
  await flush();
  return queries;
}
/** The failure message for a route and identity whose markup shows a currency, else null. */
const leakIn = (route: string, identity: string, html: string): string | null => {
  const found = findCurrency(html);
  return found === null ? null : describeLeak(route, identity, found);
};
describe('EP-40-S10 no currency while pricing is off', () => {
  it('AC1, AC4: every route in CLIENT_ROUTE_IDS renders for the owner, staff and a karigar without a currency', async () => {
    const queries = await settingsCache(false);
    const checked: string[] = [];
    const leaks: string[] = [];
    for (const id of CLIENT_ROUTE_IDS) {
      for (const who of IDENTITIES) {
        const Screen = screenFor(id);
        params.current = SAMPLE_PARAMS[id];
        let html: string;
        try {
          html = renderAs(
            who.name,
            who.role,
            <PrototypeStoreProvider>
              <Screen />
            </PrototypeStoreProvider>,
            { queries },
          );
        } finally {
          params.current = undefined;
        }
        checked.push(`${id} / ${who.name} (${who.role})`);
        const leak = leakIn(id, `${who.name} (${who.role})`, html);
        if (leak) leaks.push(leak);
      }
    }
    console.info(`currency sweep: ${checked.length} combinations\n${checked.join('\n')}`);
    expect(checked).toHaveLength(CLIENT_ROUTE_IDS.length * IDENTITIES.length);
    expect(leaks).toEqual([]);
  });
  it('AC2 control: a raw rupee figure on stock-out fails with the route and the identity named', () => {
    const html = renderAs('Rajesh Verma', 'staff', <p>Total ₹1,23,456</p>);
    const message = leakIn('stock-out', 'Rajesh Verma (staff)', html);
    expect(message).toContain('stock-out');
    expect(message).toContain('Rajesh Verma (staff)');
    expect(message).toContain('₹1,23,456');
  });
  it('control: findCurrency catches the rupee sign, Rs, INR and a lakh-grouped figure, and passes plain text and weights', () => {
    for (const shown of ['₹5', 'Rs 500', 'Rs. 500', 'INR 500', 'Total 1,23,456', '12,34,567.50']) {
      expect(findCurrency(`<p>${shown}</p>`), shown).not.toBeNull();
    }
    for (const plain of ['Parcels', '48.6500 g', 'TAG-8841', 'Rsvp', 'INRA', 'Sold 12 pieces']) {
      expect(findCurrency(`<p>${plain}</p>`), plain).toBeNull();
    }
  });
  it('control: ValueSlot prints a rupee figure with pricing on, and nothing with it off', async () => {
    const on = await settingsCache(true);
    const off = await settingsCache(false);
    const slot = <ValueSlot value={123456} label="Value" />;
    expect(findCurrency(renderAs('Sanjay Seth', 'owner', slot, { queries: on }))).not.toBeNull();
    expect(renderAs('Sanjay Seth', 'owner', slot, { queries: off })).toBe('');
  });
});
const SRC = path.resolve(import.meta.dirname, '..');
const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
describe('EP-40-S10 source guard: only ValueSlot prints a currency (BR-40-8)', () => {
  const ALLOWED = path.join('components', 'ui', 'ValueSlot.tsx');
  const files = sourceFiles(SRC).map((full) => path.relative(SRC, full));
  it('reads the web source, tests apart', () => {
    expect(files).toContain(ALLOWED);
    expect(files.filter((f) => f.endsWith('.test.tsx') || f.endsWith('.test.ts'))).toEqual([]);
  });
  it('no other file holds the rupee sign or a currency formatter', () => {
    const offenders = files
      .filter((f) => f !== ALLOWED)
      .filter((f) => {
        const source = readFileSync(path.join(SRC, f), 'utf8');
        return source.includes('₹') || source.includes("style: 'currency'");
      });
    expect(offenders, `these files print a currency outside ValueSlot: ${offenders.join(', ')}`).toEqual([]);
  });
});
