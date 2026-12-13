import { TAG_WEIGHT_MESSAGES } from '@goldsmith/shared';
import { describe, expect, it } from 'vitest';
import { createActionController } from '../../query/action-controller';
import { fail, flush, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { verdictQuery } from './match-queries';
import { mismatch044, verdict044 } from './match-test-support';
import { recordParcelTagWeight } from './parcel-queries';
import { parcel044, parcelCache } from './parcel-test-support';
import { AlreadyWeighed } from './ParcelArrival';
import { TagForm } from './TagItem';
import { TagWeightBreakdown, TagWeightCard, tagWeightInput } from './TagWeightCard';
const saved = { weightG: '0.0050', text: '5 mg', scaleId: 'SC-BENCH', byName: 'Rajesh Verma', at: '2026-10-01T10:30:00.000Z' };
async function actionOn(parcel = parcel044()) {
  const { queries, fake } = await parcelCache({ parcel });
  fake.on('recordParcelTagWeight', () => ok({ ok: true }));
  fake.on('listParcels', () => ok({ ok: true, items: [], nextCursor: null, pageSize: 50 }));
  fake.on('readRailBadges', () => ok({ ok: true }));
  fake.on('readParcelVerdict', () => ok({ ok: true, verdict: verdict044() }));
  queries.subscribe(verdictQuery(parcel.id), () => {});
  await flush();
  const record = createActionController({ def: recordParcelTagWeight, api: fake.api, queries, newKey: () => 'k1' });
  return { record, fake, parcel };
}
describe('weigh the tags on their own (EP-21-S15)', () => {
  it('AC1: 5 in mg sends the value and the unit; switching the unit sends the unit chosen; the scale goes along when known', async () => {
    const { record, fake, parcel } = await actionOn();
    expect((await record.run(tagWeightInput(parcel, '5', 'mg', 'SC-BENCH'))).ok).toBe(true);
    await flush();
    expect(fake.callsOf('recordParcelTagWeight')[0]).toMatchObject({
      input: { parcelId: 'BATCH-2026-044', version: 3, tagWeight: { value: '5', unit: 'mg' }, scaleId: 'SC-BENCH' },
      opts: { idempotencyKey: 'k1' },
    });
    await record.run(tagWeightInput(parcel, ' 0.005 ', 'g', undefined));
    expect(fake.callsOf('recordParcelTagWeight')[1].input).toEqual({ parcelId: 'BATCH-2026-044', version: 3, tagWeight: { value: '0.005', unit: 'g' } });
  });
  it('AC1: the parcel, the verdict and the lists are read again after a save', async () => {
    const { record, fake, parcel } = await actionOn();
    await record.run(tagWeightInput(parcel, '5', 'mg', undefined));
    await flush();
    expect(fake.callsOf('readParcel')).toHaveLength(2);
    expect(fake.callsOf('readParcelVerdict')).toHaveLength(2);
  });
  it('AC1: a refusal shows the server sentence as sent', async () => {
    const { record, fake, parcel } = await actionOn();
    fake.on('recordParcelTagWeight', () => fail('rule_refused', TAG_WEIGHT_MESSAGES.enter));
    const r = await record.run(tagWeightInput(parcel, '', 'mg', undefined));
    expect(r).toMatchObject({ ok: false, message: 'Enter the weight of the tags.' });
    expect(record.getSnapshot().refusal?.message).toBe('Enter the weight of the tags.');
  });
  it('AC2: the card is on the weighed-parcel screen, with mg first, and offers the other units', async () => {
    const weighed = parcel044({ pieces: [] });
    const { queries } = await parcelCache({ parcel: weighed });
    const html = renderAs('Rajesh Verma', 'staff', <AlreadyWeighed parcel={weighed} />, { queries });
    expect(html).toContain('Weigh the tags');
    expect(html).toContain('Cut the tags off and weigh them on their own.');
    expect(html).toMatch(/<option value="mg" selected="">Milligrams \(mg\)<\/option>/);
    for (const label of ['Grams (g)', 'Carats (ct)', 'Kilograms (kg)']) expect(html).toContain(label);
    expect(html).toContain('Save the tag weight');
    expect(html).toContain('Carry on with this parcel');
  });
  it('AC2: the card is on the tag page and the tagging controls stay enabled with no tag weight', async () => {
    const parcel = parcel044();
    const { queries } = await parcelCache({ parcel });
    const html = renderAs('Rajesh Verma', 'staff', <TagForm parcel={parcel} reservedTagNo="TAG-9108" others={[]} onSaved={() => {}} />, { queries });
    expect(html).toContain('Weigh the tags');
    expect(html).toMatch(/<button(?![^>]*disabled="")[^>]*>Save tag · go to item 9</);
    expect(html).toMatch(/<button(?![^>]*disabled="")[^>]*>Save and stop here</);
  });
  it('AC3: a saved tag weight shows its value, who weighed it and Change; a stopped parcel shows it read-only', async () => {
    const withTag = parcel044({ tagWeight: saved });
    const { queries } = await parcelCache({ parcel: withTag });
    const html = renderAs('Rajesh Verma', 'staff', <TagWeightCard parcel={withTag} />, { queries });
    expect(html).toContain('Tag weight');
    expect(html).toContain('5 mg');
    expect(html).toContain('weighed by Rajesh Verma');
    expect(html).toContain('>Change<');
    expect(html).not.toContain('Save the tag weight');
    const stopped = renderAs('Rajesh Verma', 'staff', <TagWeightCard parcel={{ ...withTag, status: 'stopped' }} />, { queries });
    expect(stopped).toContain('5 mg');
    expect(stopped).not.toContain('>Change<');
    expect(stopped).not.toContain('Save the tag weight');
    const none = renderAs('Rajesh Verma', 'staff', <TagWeightCard parcel={{ ...parcel044(), status: 'released' }} />, { queries });
    expect(none).toContain('No tag weight was entered. Counted as 0.');
  });
  it('EP-23-S15: the breakdown adds the pieces and the tag weight; with none entered an open parcel says it counts as 0', () => {
    const entered = verdict044({
      pieces: { grossG: '485.4950', stoneG: '38.2000', netG: '447.2950' },
      tagWeight: { weightG: '0.0050', text: '5 mg', entered: true },
    });
    const html = renderAs('Rajesh Verma', 'staff', <TagWeightBreakdown verdict={entered} />);
    expect(html).toContain('Pieces 485.4950 g + tag weight 5 mg = 485.5000 g');
    expect(renderAs('Rajesh Verma', 'staff', <TagWeightBreakdown verdict={verdict044()} />)).toContain('Tag weight not entered. Counted as 0.');
    expect(renderAs('Rajesh Verma', 'staff', <TagWeightBreakdown verdict={mismatch044()} />)).not.toContain('Counted as 0');
  });
});
