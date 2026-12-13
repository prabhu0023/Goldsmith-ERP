import { PARCEL_MESSAGES } from '@goldsmith/shared';
import { describe, expect, it } from 'vitest';
import { EVENT_QUERIES } from '../../query/event-query-map';
import { createActionController } from '../../query/action-controller';
import { flush, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { qcTick, sendTagBack } from './parcel-queries';
import { KIND, parcel044, parcelCache, piece } from './parcel-test-support';
import { CheckPiece, checkedLabel, checkedNote, checksFrozen, photoAtTaggingQuery, pieceIndex, reweighLine } from './QcCheck';
import { followParcelChannel } from './use-parcel-live';
/** BATCH-2026-043: nine pieces, three checked; TAG-9104 is the Jadau ring tagged by Deepak Rao at 14.8500 g. */
const ring = piece(4, KIND.choker, 'Jadau Uncut Emerald Cocktail Ring', { grossG: '14.8500', stoneG: '2.1000', netG: '12.7500', huid: '9X82K1' });
const NINE = [
  piece(1, KIND.haram, 'Temple Haram', { checked: true }),
  piece(2, KIND.haram, 'Temple Haram', { checked: true }),
  piece(3, KIND.haram, 'Temple Haram', { checked: true }),
  ring,
  ...[5, 6, 7, 8, 9].map((n) => piece(n, KIND.pendant, 'Meenakari Pendant')),
];
const parcel043 = (over: Parameters<typeof parcel044>[0] = {}) =>
  parcel044({ id: 'BATCH-2026-043', pieces: NINE, progress: { tagged: 9, expected: 9, checked: 3 }, stage: 3, ...over });
async function render(parcel = parcel043(), index = 3, more = {}) {
  const { queries, fake } = await parcelCache({ parcel, more });
  return { html: renderAs('Rajesh Verma', 'staff', <CheckPiece parcel={parcel} index={index} />, { queries, canQc: true }), queries, fake };
}
describe('check this piece (EP-21-S8, S9, S7 AC3, AC4, S13 AC2)', () => {
  it('S8 AC1: the re-weigh says Matches or the differs sentence; Checked stays disabled until all three are confirmed', async () => {
    expect(reweighLine(ring, '14.8500')).toBe('Matches');
    expect(reweighLine(ring, '14.8300')).toBe('Differs by 20 mg. Send the tag back to be weighed again.');
    expect(reweighLine(ring, '')).toBeNull();
    const { html } = await render();
    expect(html).toContain('Tag says');
    expect(html).toContain('14.8500 g');
    expect(html).toContain('You re-weigh');
    expect(html).toContain('Does the scale agree?');
    expect(html).toContain('Is the hallmark on the piece?');
    expect(html).toContain('I read the hallmark on the piece and it matches');
    expect(html).toContain('There is no hallmark on this piece');
    expect(html).toContain('Do the deductions look honest?');
    expect(html).toMatch(/<button(?=[^>]*disabled="")[^>]*>Checked — on to piece 5</);
    expect(html).not.toContain('There is no separate QC manager.');
    expect(html).not.toContain('You can tag pieces.');
  });
  it('QC permission: staff without QC see the piece but no actionable check, only a plain explanation', async () => {
    const { queries } = await parcelCache({ parcel: parcel043(), more: {} });
    const html = renderAs('Deepak Rao', 'staff', <CheckPiece parcel={parcel043()} index={3} />, { queries });
    expect(html).toContain('Does the scale agree?');
    expect(html).toContain('<fieldset disabled=""');
    expect(html).toContain(PARCEL_MESSAGES.qcNeedsQcStaff);
    expect(html).not.toContain('Checked — on to piece');
    expect(html).not.toContain('Send this tag back');
  });
  it('QC permission: the owner has the check without being set up for it', async () => {
    const { queries } = await parcelCache({ parcel: parcel043(), more: {} });
    const html = renderAs('Sanjay Seth', 'owner', <CheckPiece parcel={parcel043()} index={3} />, { queries });
    expect(html).toContain('Checked — on to piece 5');
    expect(html).not.toContain(PARCEL_MESSAGES.qcNeedsQcStaff);
  });
  it('S8 AC2: the header counts the checked pieces; a check sends the three answers and reads the parcel again', async () => {
    const { html, queries, fake } = await render();
    expect(html).toContain('3 of 9 pieces checked');
    expect(checkedLabel(3, 9)).toBe('Checked — on to piece 5');
    expect(checkedLabel(8, 9)).toBe('Checked');
    expect(pieceIndex(NINE, undefined)).toBe(3);
    expect(pieceIndex(NINE, 'TAG-9102')).toBe(1);
    fake.on('qcTick', () => ok({ ok: true }));
    fake.on('listParcels', () => ok({ ok: true, items: [], nextCursor: null, pageSize: 50 }));
    fake.on('readRailBadges', () => ok({ ok: true }));
    const tick = createActionController({ def: qcTick, api: fake.api, queries, newKey: () => 'k1' });
    const input = { parcelId: 'BATCH-2026-043', tagNo: 'TAG-9104', reweighG: '14.8500', scaleAgrees: true, hallmark: true, noHallmark: false, deductions: true };
    expect((await tick.run(input)).ok).toBe(true);
    await flush();
    expect(fake.callsOf('qcTick')[0].input).toEqual(input);
    expect(fake.callsOf('readParcel')).toHaveLength(2);
  });
  it('S7 AC3: "Photo at tagging" shows the first photo through a signed link', async () => {
    const withPhoto = { ...ring, photoFileIds: ['FILE-2026-00007', 'FILE-2026-00008'] };
    const parcel = parcel043({ pieces: [...NINE.slice(0, 3), withPhoto, ...NINE.slice(4)] });
    const url = '/api/files/FILE-2026-00007/display?exp=1&sig=abc';
    const { queries } = await parcelCache({
      parcel,
      more: { readFileLinks: () => ok({ ok: true, links: [{ fileId: 'FILE-2026-00007', size: 'display', url, expiresAt: '2026-10-01T19:00:00.000Z' }] }) },
    });
    queries.subscribe(photoAtTaggingQuery('FILE-2026-00007'), () => {});
    await flush();
    const html = renderAs('Deepak Rao', 'staff', <CheckPiece parcel={parcel} index={3} />, { queries });
    expect(photoAtTaggingQuery('FILE-2026-00007').input).toEqual({ files: [{ fileId: 'FILE-2026-00007', size: 'display' }] });
    expect(html).toContain(`src="${url.replace(/&/g, '&amp;')}"`);
    expect(html).toContain('Photo at tagging');
    expect(html).not.toContain('No photo');
  });
  it('S7 AC4: a tag saved with no photo shows "No photo"', async () => {
    const { html } = await render();
    expect(html).toContain('No photo');
  });
  it('S9: "Send this tag back to Deepak" sends the reason; a sent-back piece shows who asked', async () => {
    const { html, queries, fake } = await render();
    expect(html).toContain('Send this tag back to Deepak');
    fake.on('sendTagBack', () => ok({ ok: true }));
    const back = createActionController({ def: sendTagBack, api: fake.api, queries, newKey: () => 'k1' });
    const input = { parcelId: 'BATCH-2026-043', tagNo: 'TAG-9104', version: 1, reason: 'Re-weigh, scale differs by 20 mg' };
    expect((await back.run(input)).ok).toBe(true);
    expect(fake.callsOf('sendTagBack')[0].input).toEqual(input);
    const sent = { ...ring, retag: { byName: 'Rajesh Verma', at: '2026-10-01T12:00:00.000Z', reason: 'Re-weigh, scale differs by 20 mg' } };
    const marked = await render(parcel043({ pieces: [...NINE.slice(0, 3), sent, ...NINE.slice(4)] }));
    expect(marked.html).toContain('Sent back by Rajesh Verma · Re-weigh, scale differs by 20 mg');
    // A sent-back piece can't be checked until it is re-tagged (user decision).
    expect(marked.html).toContain('This piece was sent back. Re-tag it before checking.');
    expect(marked.html).toMatch(/<button(?=[^>]*disabled="")[^>]*>Checked — on to piece 5</);
  });
  it('S13 AC2: on a stopped parcel the checks are paused and every control is disabled', async () => {
    const { html } = await render(parcel043({ status: 'stopped' }));
    expect(html).toContain('This parcel is stopped, so checks are paused.');
    expect(html).toContain('<fieldset disabled=""');
    expect(checksFrozen({ status: 'open' })).toBeNull();
    expect(checksFrozen({ status: 'released' })).toBe('This parcel has been released.');
  });
  it('S13 AC2 live: the check screen follows parcel:<code>, where parcel.stopped and tag.saved (saves and send-backs) read the parcel again', () => {
    const calls: string[] = [];
    const leave = followParcelChannel({ subscribe: (c) => calls.push(`+${c}`), unsubscribe: (c) => calls.push(`-${c}`) }, 'BATCH-2026-043');
    expect(calls).toEqual(['+parcel:BATCH-2026-043']);
    leave();
    expect(calls).toEqual(['+parcel:BATCH-2026-043', '-parcel:BATCH-2026-043']);
    const reads = (topic: 'parcel.stopped' | 'tag.saved') => EVENT_QUERIES[topic]({} as never, { userId: 'USR-1' }).map((r) => r.op);
    expect(reads('parcel.stopped')).toContain('readParcel');
    expect(reads('tag.saved')).toContain('readParcel');
  });
  it('a checked piece says so and offers no Checked button', async () => {
    const { html } = await render(parcel043(), 0);
    expect(html).toMatch(/This piece is checked by Rajesh Verma .*ago\./);
    expect(html).not.toContain('Checked — on to piece');
  });
  it('a checked piece shows what was stored: who and when, the re-weigh, and "no hallmark" when that was the answer', async () => {
    const stored = { byName: 'Asha Rao', at: '2026-10-01T11:00:00.000Z', reweighG: '84.5000', scaleAgrees: true, hallmark: true, noHallmark: true, deductions: true };
    const none = parcel043({ pieces: [piece(1, KIND.haram, 'Temple Haram', { checked: true, check: stored }), ...NINE.slice(1)] });
    const { html } = await render(none, 0);
    expect(html).toMatch(/This piece is checked by Asha Rao/);
    expect(html).toMatch(/<input[^>]*checked=""[^>]*\/>There is no hallmark on this piece/);
    expect(html).not.toMatch(/<input[^>]*checked=""[^>]*\/>I read the hallmark/);
    expect(checkedNote({ check: { ...stored, byName: null, at: null } }, Date.parse('2026-10-01T12:00:00.000Z'))).toBe('This piece is checked.');
  });
});
