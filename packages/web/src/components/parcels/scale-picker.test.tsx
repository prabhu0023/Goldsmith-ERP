import { capacityWarning } from '@goldsmith/shared';
import { PrototypeStoreProvider } from '@prototype';
import { describe, expect, it } from 'vitest';
import { createActionController } from '../../query/action-controller';
import { createQueryClient } from '../../query/query-client';
import { fakeApi, fakeTimers, flush, networkFail, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { ParcelArrival } from './ParcelArrival';
import { ScalePicker, WeightField } from './ScaleAndWeights';
import { myLastScaleQuery, pinDefaultScale, rememberScale, scalesQuery, useScaleChoice } from './scale-queries';

const scale = (id: string, name: string, readabilityUnits: number, capacityUnits: number, status = 'active') => ({
  id,
  name,
  readabilityUnits,
  readabilityG: '',
  capacityUnits,
  capacityG: '',
  status,
  counterKey: null,
  version: 1,
});
const BENCH = scale('SC-BENCH', 'Bench balance', 1, 6_000_000);
const PLAT = scale('SC-PLAT', 'Platform scale', 100, 300_000_000);

type Answer = ReturnType<typeof ok> | ReturnType<typeof networkFail>;

/** A cache whose scale reads were answered before the screen renders. */
async function cacheWith({ last = ok({ ok: true, scaleId: null }), items = [BENCH, PLAT] }: { last?: Answer; items?: unknown[] } = {}) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  fake.on('listScales', () => ok({ ok: true, items, nextCursor: null, pageSize: 200 }));
  fake.on('readMyLastScale', () => last);
  queries.subscribe(scalesQuery, () => {});
  queries.subscribe(myLastScaleQuery, () => {});
  await flush();
  return { queries, fake };
}

const picker = (queries: Awaited<ReturnType<typeof cacheWith>>['queries'], value = '') =>
  renderAs('Rajesh Verma', 'staff', <ScalePicker value={value} onChange={() => {}} />, { queries });
/** Renders the default scale the screens pin new rows to, or "none" while it is not known. */
function DefaultProbe() {
  return <span>default:{useScaleChoice().defaultId ?? 'none'}</span>;
}
const defaultOf = (queries: Awaited<ReturnType<typeof cacheWith>>['queries']) =>
  /default:([^<]+)/.exec(renderAs('Rajesh Verma', 'staff', <DefaultProbe />, { queries }))?.[1];
const selected = (html: string) => /<option value="([^"]+)" selected="">/.exec(html)?.[1];

describe('scale picker from the registry (EP-14-S2, S9)', () => {
  it('S2 AC3: offers the seeded scales with their readability', async () => {
    const { queries } = await cacheWith();
    const html = picker(queries);
    expect(html).toContain('Bench balance · 0.0001 g');
    expect(html).toContain('Platform scale · 0.01 g');
  });

  it('S9 AC1: an empty row shows the scale picked last', async () => {
    const { queries } = await cacheWith({ last: ok({ ok: true, scaleId: 'SC-PLAT' }) });
    expect(selected(picker(queries))).toBe('SC-PLAT');
    expect(selected(picker(queries, 'SC-BENCH'))).toBe('SC-BENCH');
  });

  it('S9 AC3: with nothing remembered the first active scale is picked', async () => {
    const { queries } = await cacheWith();
    expect(selected(picker(queries))).toBe('SC-BENCH');
  });

  it('S9 AC4: a remembered scale that is no longer active falls back, and nothing retired is offered', async () => {
    const { queries } = await cacheWith({
      last: ok({ ok: true, scaleId: 'SC-OLD' }),
      items: [BENCH, scale('SC-OLD', 'Old balance', 10, 2_000_000, 'retired'), PLAT],
    });
    const html = picker(queries);
    expect(html).not.toContain('Old balance');
    expect(selected(html)).toBe('SC-BENCH');
  });

  it('a failed read of the remembered scale leaves the first active scale picked', async () => {
    const { queries } = await cacheWith({ last: networkFail() });
    expect(selected(picker(queries))).toBe('SC-BENCH');
  });

  it('shows loading while the scales are on their way', () => {
    expect(renderAs('Rajesh Verma', 'staff', <ScalePicker value="" onChange={() => {}} />)).toContain('Loading the scales…');
  });

  it('S9: remembering a scale refetches the remembered default', async () => {
    const { queries, fake } = await cacheWith();
    fake.on('setMyLastScale', () => ok({ ok: true }));
    const controller = createActionController({ def: rememberScale, api: fake.api, queries, newKey: () => 'key-1' });
    expect((await controller.run({ scaleId: 'SC-PLAT' })).ok).toBe(true);
    await flush();
    expect(fake.callsOf('setMyLastScale').map((c) => c.input)).toEqual([{ scaleId: 'SC-PLAT' }]);
    expect(fake.callsOf('readMyLastScale')).toHaveLength(2);
  });

  it('S9: picking Platform for tray 2 leaves tray 1 on the bench balance it showed', async () => {
    const { queries, fake } = await cacheWith();
    let trays = pinDefaultScale([{ scaleId: '' }, { scaleId: '' }], defaultOf(queries));
    expect(trays.map((t) => t.scaleId)).toEqual(['SC-BENCH', 'SC-BENCH']);

    trays = trays.map((t, i) => (i === 1 ? { scaleId: 'SC-PLAT' } : t));
    fake.on('setMyLastScale', () => ok({ ok: true }));
    fake.on('readMyLastScale', () => ok({ ok: true, scaleId: 'SC-PLAT' }));
    const controller = createActionController({ def: rememberScale, api: fake.api, queries, newKey: () => 'key-1' });
    await controller.run({ scaleId: 'SC-PLAT' });
    await flush();

    // The remembered default is now Platform (the next tray starts on it), but tray 1 does not move.
    expect(defaultOf(queries)).toBe('SC-PLAT');
    trays = pinDefaultScale(trays, defaultOf(queries));
    expect(trays.map((t) => t.scaleId)).toEqual(['SC-BENCH', 'SC-PLAT']);
    expect(selected(picker(queries, trays[0].scaleId))).toBe('SC-BENCH');
  });

  it('S9: rows are not pinned until the remembered scale has been read', async () => {
    expect(renderAs('Rajesh Verma', 'staff', <DefaultProbe />)).toContain('default:none');
    const { queries } = await cacheWith({ last: networkFail() });
    expect(defaultOf(queries)).toBe('SC-BENCH');
    const rows = [{ scaleId: 'SC-PLAT' }];
    expect(pinDefaultScale(rows, 'SC-BENCH')).toBe(rows);
  });

  it('the parcel arrival screen uses the server picker', async () => {
    const { queries } = await cacheWith({ last: ok({ ok: true, scaleId: 'SC-PLAT' }) });
    const html = renderAs(
      'Rajesh Verma',
      'staff',
      <PrototypeStoreProvider>
        <ParcelArrival />
      </PrototypeStoreProvider>,
      { queries },
    );
    expect(html).toContain('Platform scale · 0.01 g');
    expect(selected(html)).toBe('SC-PLAT');
  });
});

describe('capacity warning (EP-14-S11)', () => {
  const field = (warning: string | null) =>
    renderAs('Rajesh Verma', 'staff', <WeightField label="On the scale now" value="612.3400" onChange={() => {}} hint="Typed" warning={warning} />);

  it('AC1: 612.3400 g on the bench balance shows the capacity sentence, with an icon, not by colour alone', () => {
    const html = field(capacityWarning(BENCH, '612.3400'));
    expect(html).toContain('The bench balance takes up to 600 g.');
    expect(html).toContain('role="status"');
    expect(html).toContain('⚠');
    expect(html).not.toContain('Typed');
  });

  it('AC2, AC3: no warning at 600.0000 g, or on the platform scale', () => {
    expect(capacityWarning(BENCH, '600.0000')).toBeNull();
    const html = field(capacityWarning(PLAT, '612.3400'));
    expect(html).not.toContain('takes up to');
    expect(html).toContain('Typed');
  });
});
