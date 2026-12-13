import { capacityWarning, PARCEL_MESSAGES } from '@goldsmith/shared';
import { describe, expect, it } from 'vitest';
import { createActionController } from '../../query/action-controller';
import { fail, flush, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { AlreadyWeighed, ArrivalForm, arrivalInput, itemsToTag, itemsToTagLine, kindRowsRefusal, ParcelArrival } from './ParcelArrival';
import { pureGold, recordParcelArrival, removeParcelWeighing } from './parcel-queries';
import { inputValue, KIND, parcel044, parcelCache, SCALES } from './parcel-test-support';
import { WeightField } from './ScaleAndWeights';
const unweighed = parcel044({ stage: 1, weighings: [], pieces: [], manifest: [], version: 2 });
const TWELVE = [
  { kindId: KIND.haram, count: '4' },
  { kindId: KIND.choker, count: '4' },
  { kindId: KIND.kada, count: '2' },
  { kindId: KIND.pendant, count: '2' },
];
const resolve = (id: string) => id || 'SC-BENCH';
describe('parcel arrival (EP-21-S2, S3, S4)', () => {
  it('S2 AC1: the handed-over parcel is weighed on the bench balance with four rows adding to 12', async () => {
    const { queries, fake } = await parcelCache({ parcel: unweighed });
    const html = renderAs('Rajesh Verma', 'staff', <ArrivalForm parcel={unweighed} />, { queries });
    expect(html).toContain('A parcel has arrived from Mahesh Soni');
    expect(html).toContain('Against job MO-2026-118');
    expect(html).toContain('Which scale is this on?');
    expect(html).toContain('Bench balance · 0.0001 g');
    expect(html).toContain('Open the parcel for tagging');
    expect(html).toContain('Start tagging · 0 of 0');
    const input = arrivalInput(unweighed, [{ scaleId: 'SC-BENCH', gross: '485.5000', stone: '38.2000' }], TWELVE, { karigarId: '', poRef: '' }, resolve);
    expect(input).toEqual({
      parcelId: 'BATCH-2026-044',
      version: 2,
      weighings: [{ scaleId: 'SC-BENCH', grossG: '485.5000', stoneG: '38.2000' }],
      manifest: [
        { kindId: KIND.haram, count: 4 },
        { kindId: KIND.choker, count: 4 },
        { kindId: KIND.kada, count: 2 },
        { kindId: KIND.pendant, count: 2 },
      ],
    });
    const withTags = arrivalInput(unweighed, [{ scaleId: 'SC-BENCH', gross: '485.5000', stone: '38.2000' }], TWELVE, { karigarId: '', poRef: '' }, resolve, { value: ' 5 ', unit: 'mg' });
    expect(withTags).toMatchObject({ tagWeight: { value: '5', unit: 'mg' } });
    expect(arrivalInput(unweighed, [{ scaleId: 'SC-BENCH', gross: '485.5000', stone: '38.2000' }], TWELVE, { karigarId: '', poRef: '' }, resolve, { value: '', unit: 'mg' })).not.toHaveProperty('tagWeight');
    expect(`Start tagging · 0 of ${itemsToTag(TWELVE)}`).toBe('Start tagging · 0 of 12');
    fake.on('recordParcelArrival', () => ok({ ok: true, id: 'BATCH-2026-044' }));
    fake.on('listParcels', () => ok({ ok: true, items: [], nextCursor: null, pageSize: 50 }));
    fake.on('readRailBadges', () => ok({ ok: true }));
    const arrive = createActionController({ def: recordParcelArrival, api: fake.api, queries, newKey: () => 'k1' });
    expect(await arrive.run(input)).toMatchObject({ ok: true, data: { id: 'BATCH-2026-044' } });
    await flush();
    expect(fake.callsOf('recordParcelArrival')[0].opts).toMatchObject({ idempotencyKey: 'k1' });
    expect(fake.callsOf('readParcel')).toHaveLength(2);
  });
  it('S2 AC2: both weights start empty and the pure gold line shows nothing until both are typed', async () => {
    const { queries } = await parcelCache({ parcel: unweighed });
    const html = renderAs('Rajesh Verma', 'staff', <ArrivalForm parcel={unweighed} />, { queries });
    expect(inputValue(html, 'Everything on the scale together')).toBe('');
    expect(inputValue(html, 'Of that, the stones, pearls, lac. Anything not gold')).toBe('');
    expect(html).toContain('So the pure gold in this parcel is');
    expect(html).not.toContain('447.3000');
    expect(pureGold([{ gross: '485.5000', stone: '' }])).toBeNull();
    expect(pureGold([{ gross: '485.5000', stone: '38.2000' }])).toEqual({ netG: '447.3000', formula: '485.5000 − 38.2000' });
  });
  it('S2 AC3: a refusal shows the server sentence; an empty gross goes as 0 so the server answers with the story sentence', async () => {
    const { queries, fake } = await parcelCache({ parcel: unweighed });
    fake.on('recordParcelArrival', () => fail('rule_refused', PARCEL_MESSAGES.parcelStonesAboveGross));
    const arrive = createActionController({ def: recordParcelArrival, api: fake.api, queries, newKey: () => 'k1' });
    const r = await arrive.run(arrivalInput(unweighed, [{ scaleId: 'SC-BENCH', gross: '485.5000', stone: '490.0000' }], TWELVE, { karigarId: '', poRef: '' }, resolve));
    expect(r).toMatchObject({ ok: false, message: 'Stones cannot weigh more than the whole parcel.' });
    expect(arrive.getSnapshot().refusal?.message).toBe('Stones cannot weigh more than the whole parcel.');
    const empty = arrivalInput(unweighed, [{ scaleId: 'SC-BENCH', gross: '', stone: '0' }], TWELVE, { karigarId: '', poRef: '' }, resolve);
    expect(empty.weighings[0].grossG).toBe('0');
  });
  it('S2 AC4: the item line adds the rows up and there is no total field', async () => {
    const { queries } = await parcelCache({ parcel: unweighed });
    const html = renderAs('Rajesh Verma', 'staff', <ArrivalForm parcel={unweighed} />, { queries });
    expect(html).toContain('Add another kind of item');
    expect(html).toContain('That is 0 items to tag in the next step');
    expect(html).not.toMatch(/>Total</i);
    expect(itemsToTagLine(itemsToTag(TWELVE))).toBe('That is 12 items to tag in the next step');
    expect(itemsToTagLine(itemsToTag([...TWELVE, { kindId: 'CAT-009', count: '1' }]))).toBe('That is 13 items to tag in the next step');
    expect(itemsToTagLine(1)).toBe('That is 1 item to tag in the next step');
    expect(kindRowsRefusal([{ kindId: KIND.haram, count: '' }])).toBe('Every kind of item needs a whole number of pieces.');
    expect(kindRowsRefusal(TWELVE)).toBeNull();
  });
  it('S2 AC5: a weighed parcel shows "BATCH-2026-044 is already weighed" with its saved figures', async () => {
    const weighed = parcel044({ pieces: [] });
    const { queries, fake } = await parcelCache({ parcel: weighed });
    const html = renderAs('Rajesh Verma', 'staff', <AlreadyWeighed parcel={weighed} />, { queries });
    expect(html).toContain('BATCH-2026-044 is already weighed');
    expect(html).toContain('485.5000 g');
    expect(html).toContain('38.2000 g');
    expect(html).toContain('447.3000 g');
    expect(html).toContain('Temple Haram · 4');
    expect(html).toContain('Add Tray 2');
    fake.on('recordParcelArrival', () => fail('rule_refused', PARCEL_MESSAGES.alreadyWeighed));
    const arrive = createActionController({ def: recordParcelArrival, api: fake.api, queries, newKey: () => 'k1' });
    await arrive.run({ parcelId: weighed.id, version: 3, weighings: [], manifest: [] });
    expect(arrive.getSnapshot().refusal?.message).toBe('This parcel has already been weighed.');
    // Once a tag exists no tray can be added.
    expect(renderAs('Rajesh Verma', 'staff', <AlreadyWeighed parcel={parcel044()} />, { queries })).not.toContain('Add Tray');
  });
  it('S3 remove: before tagging each of two or more trays has "Remove this tray", which sends its tray number; never with one weighing or after a tag', async () => {
    const one = parcel044({ pieces: [] });
    const two = parcel044({ pieces: [], weighings: [{ ...one.weighings[0], trayNo: 1, label: 'Tray 1' }, { ...one.weighings[0], trayNo: 2, label: 'Tray 2' }] });
    const { queries, fake } = await parcelCache({ parcel: two });
    const html = renderAs('Rajesh Verma', 'staff', <AlreadyWeighed parcel={two} />, { queries });
    expect(html.match(/Remove this tray/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Remove Tray 2"');
    expect(renderAs('Rajesh Verma', 'staff', <AlreadyWeighed parcel={one} />, { queries })).not.toContain('Remove this tray');
    expect(renderAs('Rajesh Verma', 'staff', <AlreadyWeighed parcel={{ ...two, pieces: parcel044().pieces }} />, { queries })).not.toContain('Remove this tray');
    fake.on('removeParcelWeighing', () => ok({ ok: true }));
    const remove = createActionController({ def: removeParcelWeighing, api: fake.api, queries, newKey: () => 'k1' });
    expect((await remove.run({ parcelId: two.id, version: two.version, trayNo: 2 })).ok).toBe(true);
    expect(fake.callsOf('removeParcelWeighing')[0].input).toEqual({ parcelId: two.id, version: two.version, trayNo: 2 });
  });
  it('S3 AC1, AC2: trays go in order, each on its own scale, and the pure gold line sums them', () => {
    const rows = [
      { scaleId: 'SC-PLAT', gross: '300.0000', stone: '20.0000' },
      { scaleId: 'SC-BENCH', gross: '185.5000', stone: '18.2000' },
    ];
    expect(arrivalInput(unweighed, rows, TWELVE, { karigarId: '', poRef: '' }, resolve).weighings).toEqual([
      { scaleId: 'SC-PLAT', grossG: '300.0000', stoneG: '20.0000' },
      { scaleId: 'SC-BENCH', grossG: '185.5000', stoneG: '18.2000' },
    ]);
    expect(pureGold(rows)).toEqual({ netG: '447.3000', formula: '485.5000 − 38.2000' });
  });
  it('S3 AC5: a tray above the bench balance capacity shows the warning beside that tray', () => {
    const html = renderAs(
      'Rajesh Verma',
      'staff',
      <WeightField label="Everything on this tray together" value="612.3400" onChange={() => {}} warning={capacityWarning(SCALES[0], '612.3400')} />,
    );
    expect(html).toContain('The bench balance takes up to 600 g.');
    expect(html).toContain('role="status"');
  });
  it('S4 AC3, AC4: with no hand-over the screen offers the active karigars and a PO field, with no job line', async () => {
    const { queries } = await parcelCache();
    const html = renderAs('Rajesh Verma', 'staff', <ParcelArrival />, { queries });
    expect(html).toContain('Who sent it');
    expect(html).toContain('Which karigar?');
    expect(html).toContain('Mahesh Soni · KG-03');
    expect(html).toContain('placeholder="PO-2026-915"');
    expect(html).toContain('Weigh the whole thing first, then say what is inside');
    expect(html).not.toContain('Against job');
    const rows = [{ scaleId: 'SC-BENCH', gross: '100.0000', stone: '0' }];
    expect(arrivalInput(undefined, rows, TWELVE, { karigarId: 'KG-03', poRef: '  ' }, resolve)).not.toHaveProperty('poRef');
    expect(arrivalInput(undefined, rows, TWELVE, { karigarId: 'KG-03', poRef: ' PO-2026-915 ' }, resolve)).toMatchObject({
      karigarId: 'KG-03',
      poRef: 'PO-2026-915',
    });
  });
});
