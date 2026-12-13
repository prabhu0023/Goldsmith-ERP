import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PARCEL_MESSAGES } from '@goldsmith/shared';
import { describe, expect, it } from 'vitest';
import { createActionController } from '../../query/action-controller';
import { EVENT_QUERIES } from '../../query/event-query-map';
import { fail, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { kindsLeft, pureGold, reserveTag, reservedTagTaken, saveTag } from './parcel-queries';
import { inputValue, KIND, parcel044, parcelCache, piece, SEVEN } from './parcel-test-support';
import { frozenReason, kindNotice, presenceLines, subTypeAfterKindChange, TagForm, TagPhotoGrid, uploadInOrder } from './TagItem';
const noop = () => {};
async function render(parcel = parcel044(), props: Partial<Parameters<typeof TagForm>[0]> = {}) {
  const { queries } = await parcelCache({ parcel });
  return renderAs('Rajesh Verma', 'staff', <TagForm parcel={parcel} reservedTagNo="TAG-9108" others={[]} onSaved={noop} {...props} />, { queries });
}
async function renderSlip(editing: ReturnType<typeof piece>) {
  const parcel = parcel044();
  const { queries } = await parcelCache({ parcel, withSlip: true });
  return renderAs('Rajesh Verma', 'staff', <TagForm parcel={parcel} reservedTagNo={null} others={[]} onSaved={noop} editing={editing} />, { queries });
}
const KUNDAN_ONLY = ['Real ruby', 'Wax weight', 'Setting pcs'];
const DEEPAK = { userId: 'u-deepak', name: 'Deepak Rao' };
describe('tag one item (EP-21-S6, S7, S11, S12, S13)', () => {
  it('S6 AC1: item 8 of 12 opens with the reserved number, empty weights and what is still to tag', async () => {
    const html = await render();
    expect(html).toContain('Tag item 8 of 12');
    expect(inputValue(html, 'New tag number')).toBe('TAG-9108');
    expect(html).toMatch(/<input[^>]*readOnly=""[^>]*value="TAG-9108"/);
    expect(inputValue(html, 'On the scale now')).toBe('');
    expect(inputValue(html, 'Stones, kemp, lac on this piece')).toBe('');
    expect(html).toContain('This parcel');
    expect(html).toContain('items tagged so far');
    expect(html).toContain('Still to tag');
    expect(html).toContain('Temple Haram · 1 left');
    expect(html).not.toContain('Polki Kada · pair · 0 left');
    expect(html).toContain('Save tag · go to item 9');
    expect(html).toContain('Save and stop here');
  });
  it('S6 AC1: the kind picker offers the parcel kinds first with how many are left, then every other active kind', async () => {
    const html = await render();
    expect(html).toContain('<optgroup label="On this parcel">');
    expect(html).toContain('<optgroup label="Other kinds">');
    expect(html).toContain('Temple Haram · 1 of these still to tag');
    expect(html).toContain('Meenakari Pendant · 2 of these still to tag');
    // A kind whose listed count is all tagged is still offered, with 0 left.
    expect(html).toContain('Polki Kada · pair · 0 of these still to tag');
    // A kind the parcel does not list is offered under "Other kinds".
    expect(html.indexOf('Vanki')).toBeGreaterThan(html.indexOf('<optgroup label="Other kinds">'));
    expect(html.indexOf('Temple Haram · 1 of these')).toBeLessThan(html.indexOf('<optgroup label="Other kinds">'));
    expect(html).toContain("Kinds on this parcel&#x27;s list come first. Any other kind can be picked.");
  });
  it('a re-tag of a piece of another kind opens with that kind picked and the hint that the owner sees it at the match', async () => {
    const vanki = piece(3, 'CAT-009', 'Vanki');
    const html = await render(parcel044(), { editing: vanki, reservedTagNo: null });
    expect(html).toMatch(/<option value="CAT-009" selected="">Vanki<\/option>/);
    expect(html).toContain("Not on this parcel&#x27;s list. The owner sees it at the match.");
  });
  it('the sub-type picker offers only the active sub-types of the chosen kind, and nothing for a kind without any', async () => {
    const choker = await render(parcel044(), { editing: piece(2, KIND.choker, 'Kundan Choker'), reservedTagNo: null });
    expect(choker).toContain('Sub-type');
    expect(choker).toContain('>Light<');
    expect(choker).toContain('>Exclusive<');
    expect(choker).not.toContain('Heavy');
    expect(choker).not.toContain('Pair set');
    const haram = await render();
    expect(haram).not.toContain('Sub-type');
    expect(haram).not.toContain('>Light<');
  });
  it('a re-tag opens with the sub-type the piece holds, a retired one marked', async () => {
    const light = piece(2, KIND.choker, 'Kundan Choker', { subTypeId: 'SUB-001', subType: 'Light' });
    expect(await render(parcel044(), { editing: light, reservedTagNo: null })).toMatch(/<option value="SUB-001" selected="">Light<\/option>/);
    const heavy = piece(2, KIND.choker, 'Kundan Choker', { subTypeId: 'SUB-003', subType: 'Heavy' });
    expect(await render(parcel044(), { editing: heavy, reservedTagNo: null })).toMatch(/<option value="SUB-003" selected="">Heavy \(retired\)<\/option>/);
  });
  it('the Kundan-only lines show for a Kundan sub-type or a Kundan style, and for no other piece', async () => {
    const bySubType = await renderSlip(piece(2, KIND.choker, 'Kundan Choker', { subTypeId: 'SUB-005', subType: 'Kundan' }));
    const byStyle = await renderSlip(piece(2, KIND.choker, 'Kundan Choker', { styleId: 'STY-002' }));
    for (const html of [bySubType, byStyle]) for (const text of KUNDAN_ONLY) expect(html).toContain(text);
    const plain = await renderSlip(piece(2, KIND.choker, 'Kundan Choker', { subTypeId: 'SUB-001', subType: 'Light', styleId: 'STY-001' }));
    expect(plain).toContain('>Pearls<');
    for (const text of KUNDAN_ONLY) expect(plain).not.toContain(text);
  });
  it('a re-tag of a Kundan piece opens the Setting pcs box at the saved count, and empty when none was saved', async () => {
    const kundan = { subTypeId: 'SUB-005', subType: 'Kundan' };
    expect(inputValue(await renderSlip(piece(2, KIND.choker, 'Kundan Choker', { ...kundan, stoneCount: 5 })), 'Setting pcs')).toBe('5');
    expect(inputValue(await renderSlip(piece(2, KIND.choker, 'Kundan Choker', kundan)), 'Setting pcs')).toBe('');
  });
  it('the sub-type is kept for the same kind and cleared when the kind changes', () => {
    expect(subTypeAfterKindChange(KIND.choker, KIND.choker, 'SUB-001')).toBe('SUB-001');
    expect(subTypeAfterKindChange(KIND.choker, KIND.kada, 'SUB-001')).toBe('');
    expect(subTypeAfterKindChange(KIND.choker, KIND.kada, '')).toBe('');
  });
  it('a save carries the sub-type code', async () => {
    const { queries, fake } = await parcelCache({ parcel: parcel044() });
    fake.on('saveTag', () => ok({ ok: true }));
    const save = createActionController({ def: saveTag, api: fake.api, queries, newKey: () => 'k1' });
    const input = { parcelId: 'BATCH-2026-044', tagNo: 'TAG-9108', kindId: KIND.choker, subTypeId: 'SUB-001', name: 'Kundan Choker', grossG: '84.5000', stoneG: '6.1000', scaleId: 'SC-BENCH' };
    await save.run(input);
    expect(fake.callsOf('saveTag')[0].input).toEqual(input);
  });
  it('S6 AC2: the pure gold line reads 78.4000 g for 84.5000 and 6.1000', () => {
    expect(pureGold([{ gross: '84.5000', stone: '6.1000' }])).toEqual({ netG: '78.4000', formula: '84.5000 − 6.1000' });
  });
  it('S6 AC3: item 9 opens with empty weights; nothing carries over from the piece before', async () => {
    const eight = [...SEVEN, piece(8, KIND.haram, 'Temple Haram')];
    const html = await render(parcel044({ pieces: eight, netSoFarG: '627.2000' }), { reservedTagNo: 'TAG-9109' });
    expect(html).toContain('Tag item 9 of 12');
    expect(html).toContain('8 of 12');
    expect(inputValue(html, 'On the scale now')).toBe('');
    expect(inputValue(html, 'Stones, kemp, lac on this piece')).toBe('');
    expect(html).not.toContain('value="84.5000"');
  });
  it('S9 AC4: a re-tag shows the tag number and text fields, with the weights empty and the old figures as hints', async () => {
    const sentBack = piece(7, KIND.kada, 'Polki Kada · pair', {
      huid: '4T71M9',
      size: '2.4',
      retag: { byName: 'Rajesh Verma', at: '2026-10-01T12:00:00.000Z', reason: 'Re-weigh, scale differs by 20 mg' },
    });
    const parcel = parcel044({ pieces: [...SEVEN.slice(0, 6), sentBack] });
    const html = await render(parcel, { editing: sentBack, reservedTagNo: null });
    expect(html).toContain('Re-tag TAG-9107');
    expect(inputValue(html, 'New tag number')).toBe('TAG-9107');
    expect(inputValue(html, 'Hallmark HUID')).toBe('4T71M9');
    expect(inputValue(html, 'On the scale now')).toBe('');
    expect(html).toContain('Was 84.5000 g');
    expect(html).toContain('Sent back by Rajesh Verma · Re-weigh, scale differs by 20 mg');
    // Its own kind keeps room for it, though the list is full.
    expect(kindsLeft(parcel, sentBack).find((k) => k.kindId === KIND.kada)?.left).toBe(1);
  });
  it('S7 AC1: photos upload one by one in the order added', async () => {
    const sent: string[] = [];
    const upload = async (_file: Blob, name: string) => {
      sent.push(name);
      return { ok: true as const, id: `FILE-2026-0000${sent.length}` };
    };
    const files = ['front.jpg', 'side.jpg', 'clasp.jpg'].map((name) => ({ file: new Blob(['x'], { type: 'image/jpeg' }), name }));
    const out = await uploadInOrder(files, upload);
    expect(sent).toEqual(['front.jpg', 'side.jpg', 'clasp.jpg']);
    expect(out).toEqual({
      added: [
        { id: 'FILE-2026-00001', name: 'front.jpg' },
        { id: 'FILE-2026-00002', name: 'side.jpg' },
        { id: 'FILE-2026-00003', name: 'clasp.jpg' },
      ],
      error: null,
    });
    expect(await render()).toMatch(/>Add photo<input type="file"/);
    const { queries } = await parcelCache();
    const grid = renderAs(
      'Rajesh Verma',
      'staff',
      <TagPhotoGrid photos={[{ id: 'FILE-1', name: 'front.jpg', previewUrl: 'blob:front' }]} uploading={false} onRemove={noop} onPick={noop} />,
      { queries },
    );
    expect(grid).toContain('src="blob:front"');
    expect(grid).toContain('aria-label="Remove photo 1"');
    const form = await render();
    for (const gone of ['>Style<', '>Collection<', '>Description<']) expect(form).not.toContain(gone);
    const withPhotos = piece(7, KIND.kada, 'Polki Kada · pair', { photoFileIds: ['FILE-2026-00001'] });
    expect(await render(parcel044(), { editing: withPhotos, reservedTagNo: null })).toContain('Add more<input');
  });
  it('S7 AC2: a refused upload gives the server sentence and keeps the photos before it', async () => {
    const sentence = 'The file is larger than 10 MB, the largest allowed.';
    const upload = async (_file: Blob, name: string) =>
      name === 'big.jpg' ? { ok: false as const, code: 'validation' as const, message: sentence } : { ok: true as const, id: 'FILE-2026-00001' };
    const files = ['front.jpg', 'big.jpg', 'side.jpg'].map((name) => ({ file: new Blob(['x']), name }));
    expect(await uploadInOrder(files, upload)).toEqual({ added: [{ id: 'FILE-2026-00001', name: 'front.jpg' }], error: sentence });
  });
  it('S7 AC5: TagItem.tsx no longer imports the bundled images', () => {
    const source = readFileSync(fileURLToPath(new URL('./TagItem.tsx', import.meta.url)), 'utf8');
    expect(source).not.toContain('data/images');
    expect(source).not.toContain('assets/images');
  });
  it('S11 AC2: a picked kind filled by another save shows a hint, not a refusal; a kind off the list shows its own hint', () => {
    const four = [...SEVEN, piece(8, KIND.haram, 'Temple Haram · Chettinad')];
    const parcel = parcel044({ pieces: four });
    parcel.manifest[0] = { ...parcel.manifest[0], kind: 'Temple Haram · Chettinad' };
    expect(kindNotice(kindsLeft(parcel), KIND.haram)).toBe(
      'All 4 Temple Haram · Chettinad on the list are already tagged. The owner sees the extra one at the match.',
    );
    expect(kindNotice(kindsLeft(parcel), KIND.pendant)).toBeNull();
    expect(kindNotice(kindsLeft(parcel), 'CAT-009')).toBe("Not on this parcel's list. The owner sees it at the match.");
    expect(kindNotice(kindsLeft(parcel), '')).toBeNull();
  });
  it('S11 AC2: a save of a kind off the list goes through with the category name', async () => {
    const { queries, fake } = await parcelCache({ parcel: parcel044() });
    fake.on('saveTag', () => ok({ ok: true, id: 'TAG-9108' }));
    const save = createActionController({ def: saveTag, api: fake.api, queries, newKey: () => 'k1' });
    expect((await save.run({ parcelId: 'BATCH-2026-044', tagNo: 'TAG-9108', kindId: 'CAT-009', name: 'Vanki', grossG: '84.5000', stoneG: '6.1000', scaleId: 'SC-BENCH' })).ok).toBe(true);
    expect(fake.callsOf('saveTag')[0].input).toMatchObject({ kindId: 'CAT-009', name: 'Vanki' });
  });
  it('S11 AC2: a refusal at the list total shows the server sentence', async () => {
    const { queries, fake } = await parcelCache({ parcel: parcel044() });
    fake.on('saveTag', () => fail('rule_refused', "All 12 items on this parcel's list are already tagged."));
    const save = createActionController({ def: saveTag, api: fake.api, queries, newKey: () => 'k1' });
    await save.run({ parcelId: 'BATCH-2026-044', tagNo: 'TAG-9108', kindId: KIND.haram, name: 'Temple Haram', grossG: '84.5000', stoneG: '6.1000', scaleId: 'SC-BENCH' });
    expect(save.getSnapshot().refusal?.message).toBe("All 12 items on this parcel's list are already tagged.");
  });
  it('S11 AC3: when another save takes the reserved number, a new one is reserved', async () => {
    const taken = parcel044({ pieces: [...SEVEN, piece(8, KIND.haram, 'Temple Haram')] });
    expect(reservedTagTaken(taken, 'TAG-9108')).toBe(true);
    expect(reservedTagTaken(parcel044(), 'TAG-9108')).toBe(false);
    const { queries, fake } = await parcelCache({ parcel: taken });
    fake.on('reserveTagNumber', () => ok({ ok: true, tagNo: 'TAG-9109' }));
    const reserve = createActionController({ def: reserveTag, api: fake.api, queries, newKey: () => 'k1' });
    expect(await reserve.run({})).toMatchObject({ ok: true, data: { tagNo: 'TAG-9109' } });
  });
  it('S11 AC1, AC4: a tag saved elsewhere and a stop both refetch the open parcel', () => {
    const me = { userId: 'u-staff' };
    expect(EVENT_QUERIES['tag.saved']({} as never, me).map((r) => r.op)).toContain('readParcel');
    expect(EVENT_QUERIES['parcel.stopped']({} as never, me).map((r) => r.op)).toContain('readParcel');
  });
  it('S12 AC1: "Deepak Rao is also on item 8" for someone on the same tag, and the panel names who is tagging', async () => {
    const html = await render(parcel044(), { others: [{ ...DEEPAK, pieceId: 'TAG-9108' }] });
    expect(html).toContain('Deepak Rao is also on item 8');
    expect(html).toContain('Also tagging: Deepak Rao');
  });
  it('S12 AC2: once Deepak moves to another item or leaves, the line goes', async () => {
    const moved = await render(parcel044(), { others: [{ ...DEEPAK, pieceId: 'TAG-9109' }] });
    expect(moved).not.toContain('is also on item');
    expect(moved).toContain('Also tagging: Deepak Rao');
    const left = await render(parcel044(), { others: [] });
    expect(left).not.toContain('Deepak Rao');
    expect(presenceLines([{ ...DEEPAK }], 'TAG-9108', 8).onItem).toEqual([]);
  });
  it('S13 AC1: on a stopped parcel every field and button is disabled with the stopped sentence', async () => {
    const html = await render(parcel044({ status: 'stopped' }));
    expect(html).toContain('This parcel is stopped. Only the owner can start it again.');
    const form = html.slice(html.indexOf('<fieldset'));
    expect(form).toMatch(/^<fieldset disabled=""/);
    expect(form).toContain('Save tag · go to item 9');
    expect(form).toContain('New tag number');
    expect(frozenReason(parcel044({ status: 'released' }))).toBe(PARCEL_MESSAGES.released);
  });
  it('S13 AC2: the same open form freezes when the refetched parcel is stopped, keeping its values', async () => {
    const open = await render(parcel044());
    const stopped = await render(parcel044({ status: 'stopped' }));
    expect(open).not.toContain('<fieldset disabled=""');
    expect(stopped).toContain('<fieldset disabled=""');
    // The reserved number (and so whatever is typed) is still on the frozen form.
    expect(inputValue(stopped, 'New tag number')).toBe('TAG-9108');
  });
  it('S13 AC4: the piece the owner asked to re-check stays open on a stopped parcel; others stay frozen', async () => {
    const parcel = parcel044({ status: 'stopped', resolution: 'rechecking', recheckTagNo: 'TAG-9107' });
    const recheck = SEVEN[6];
    expect(frozenReason(parcel, recheck)).toBeNull();
    expect(frozenReason(parcel, SEVEN[5])).toBe(PARCEL_MESSAGES.stopped);
    expect(frozenReason(parcel)).toBe(PARCEL_MESSAGES.stopped);
    const html = await render(parcel, { editing: recheck, reservedTagNo: null });
    expect(html).not.toContain('<fieldset disabled=""');
    expect(html).toContain('The owner asked for TAG-9107 to be weighed again.');
  });
  it('a saved piece shows "Print label" and its hint, outside the disabled fieldset; a new piece shows neither', async () => {
    const saved = SEVEN[6];
    const html = await render(parcel044({ status: 'released' }), { editing: saved, reservedTagNo: null });
    expect(html).toContain('Print label');
    expect(html).toContain('Prints the saved tag. Save the tag first if you changed anything.');
    expect(html.indexOf('Print label')).toBeLessThan(html.indexOf('<fieldset'));
    const fresh = await render();
    expect(fresh).not.toContain('Print label');
    expect(fresh).not.toContain('Prints the saved tag.');
  });
});
