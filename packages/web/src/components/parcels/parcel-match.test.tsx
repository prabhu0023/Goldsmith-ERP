import { MATCH_MESSAGES, PARCEL_MESSAGES } from '@goldsmith/shared';
import { describe, expect, it } from 'vitest';
import { createActionController } from '../../query/action-controller';
import { EVENT_QUERIES } from '../../query/event-query-map';
import { fail, flush, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { releaseParcel, signedMg, timesCeiling, verdictQuery } from './match-queries';
import { problemsOnQuery } from '../problems/problem-queries';
import { problem, problemsOn } from '../problems/problem-test-support';
import { mismatch044, verdict044 } from './match-test-support';
import { KIND, parcel044, parcelCache, piece } from './parcel-test-support';
import { MatchView } from './ParcelMatch';
const TWELVE = Array.from({ length: 12 }, (_, i) => piece(i + 1, KIND.haram, 'Temple Haram', { checked: true }));
const parcel = (n = 12, over = {}) => parcel044({ pieces: TWELVE.slice(0, n), stage: 3, ...over });
async function render(v = verdict044(), p = parcel(), role: 'staff' | 'owner' = 'staff', more = {}) {
  const { queries, fake, clock } = await parcelCache({ parcel: p, more: { readParcelVerdict: () => ok({ ok: true, verdict: v }), ...more } });
  queries.subscribe(verdictQuery(p.id), () => {});
  await flush();
  const name = role === 'owner' ? 'Sanjay Seth' : 'Rajesh Verma';
  return { html: renderAs(name, role, <MatchView parcel={p} verdict={v} />, { queries, canQc: true }), queries, fake, clock };
}
const releaseButton = /<button(?![^>]*disabled="")[^>]*>Release 12 pieces into stock</;
const LISTED_12 = [
  ...Array.from({ length: 4 }, (_, i) => piece(i + 1, KIND.haram, 'Temple Haram', { checked: true })),
  ...Array.from({ length: 4 }, (_, i) => piece(i + 5, KIND.choker, 'Kundan Choker', { checked: true })),
  ...Array.from({ length: 2 }, (_, i) => piece(i + 9, KIND.kada, 'Polki Kada · pair', { checked: true })),
  ...Array.from({ length: 2 }, (_, i) => piece(i + 11, KIND.pendant, 'Meenakari Pendant', { checked: true })),
];
describe('match and release (EP-23-S3 to S6)', () => {
  it('kind difference: a line of listed against tagged kinds shows when they differ, and never changes the verdict or the release', async () => {
    const swapped = LISTED_12.map((p, i) => (i === 11 ? piece(12, 'CAT-009', 'Vanki', { checked: true }) : p));
    const { html } = await render(verdict044(), parcel044({ pieces: swapped, stage: 3 }));
    expect(html).toContain(
      'Listed: Temple Haram 4, Kundan Choker 4, Polki Kada · pair 2, Meenakari Pendant 2 · Tagged: Temple Haram 4, Kundan Choker 4, Polki Kada · pair 2, Meenakari Pendant 1, Vanki 1',
    );
    expect(html).toContain(MATCH_MESSAGES.everythingMatches);
    expect(html).toMatch(releaseButton);
    expect(html).not.toContain(MATCH_MESSAGES.stoppedNotice);
  });
  it('kind difference: no line when the tagged kinds are the listed kinds', async () => {
    const { html } = await render(verdict044(), parcel044({ pieces: LISTED_12, stage: 3 }));
    expect(html).not.toContain('Listed:');
    expect(html).not.toContain('kind-difference');
  });
  it('S3 AC1: a tag saved by Deepak refetches the verdict; the screen then reads 12 of 12 tagged, every gap 0, exactly 0 mg', async () => {
    const before = verdict044({ verdict: 'incomplete', tagged: 11, checked: 11, gap: null, gapUnits: null, worstG: null, worstMg: null });
    let answer = before;
    const { queries, fake, clock } = await render(before, parcel(11), 'staff', { readParcelVerdict: () => ok({ ok: true, verdict: answer }) });
    expect(fake.callsOf('readParcelVerdict')).toHaveLength(1);
    answer = verdict044();
    queries.invalidate(EVENT_QUERIES['tag.saved']({} as never, { userId: 'u-staff' }));
    await clock.advance(1000);
    expect(fake.callsOf('readParcelVerdict')).toHaveLength(2);
    const now = queries.getSnapshot(verdictQuery('BATCH-2026-044')).data?.verdict;
    expect(now?.tagged).toBe(12);
    const html = renderAs('Rajesh Verma', 'staff', <MatchView parcel={parcel()} verdict={now!} />, { queries });
    expect(html).toContain('Every item on the list must be tagged');
    expect(html).toContain('12 of 12 tagged');
    expect(html).toContain('The parcel said');
    expect(html).toContain('The 12 tags say');
    expect(html).toContain('Stones, pearls, lac');
    expect(html).toContain('The gap on pure gold, either way');
    expect(html).toContain('exactly 0 mg');
    expect(html).toContain(MATCH_MESSAGES.everythingMatches);
    expect(signedMg(0)).toBe('0');
  });
  it('S3 AC2: a last-digit gap of −0.0004 g sits short inside the band, with the G10 band line', async () => {
    const v = verdict044({ verdict: 'last_digit', gapUnits: { gross: -4, stone: 0, net: -4 }, worstMg: '0.4 mg' });
    const { html } = await render(v);
    expect(html).toContain('0.4 mg short');
    expect(html).toContain('The faint band is ±0.00065 g — all that 13 weighings of rounding could ever explain.');
    expect(signedMg(-4)).toBe('−0.4 mg');
  });
  it('S3 AC3: a mismatch offers no release button and reads "Stopped. Only the owner can clear it."', async () => {
    const { html } = await render(mismatch044());
    expect(html).toContain(MATCH_MESSAGES.stoppedNotice);
    expect(html).toContain('Gold unaccounted for: 138 mg short, 212 times what rounding could explain.');
    expect(html).not.toContain('into stock</button>');
    expect(timesCeiling(1380, 13)).toBe(212);
  });
  it('S3 AC4: while incomplete the gap column is empty and the count reads 8 of 12 tagged', async () => {
    const v = verdict044({ verdict: 'incomplete', tagged: 8, checked: 0, gap: null, gapUnits: null, worstG: null, worstMg: null });
    const { html } = await render(v, parcel(8));
    expect(html).toContain('8 of 12 tagged');
    expect(html).not.toContain('The gap on pure gold, either way');
    expect(html).not.toMatch(/>[−+]?\d[^<]* mg<\/td>/);
    expect(html).toContain('4 items still to tag.');
  });
  it('S4 AC1: an exact, fully checked parcel offers "Release 12 pieces into stock" with the settles note; the release sends the version and refetches the verdict', async () => {
    const { html, queries, fake } = await render();
    expect(html).toMatch(releaseButton);
    expect(html).toContain('Releasing also closes Mahesh Soni&#x27;s job and settles the gold issued against it.');
    fake.on('releaseParcel', () => ok({ ok: true, id: 'BATCH-2026-044' }));
    fake.on('listParcels', () => ok({ ok: true, items: [], nextCursor: null, pageSize: 50 }));
    fake.on('readRailBadges', () => ok({ ok: true }));
    const release = createActionController({ def: releaseParcel, api: fake.api, queries, newKey: () => 'k1' });
    expect((await release.run({ parcelId: 'BATCH-2026-044', version: 5 })).ok).toBe(true);
    await flush();
    expect(fake.callsOf('releaseParcel')[0]).toMatchObject({ input: { parcelId: 'BATCH-2026-044', version: 5 }, opts: { idempotencyKey: 'k1' } });
    expect(fake.callsOf('readParcelVerdict')).toHaveLength(2);
    expect(fake.callsOf('readParcel')).toHaveLength(2);
  });
  it('S4: with 11 of 12 checked the release waits; the checks panel leads to parcel-qc (FU-EP21-07)', async () => {
    const p = parcel(12, { pieces: [...TWELVE.slice(0, 11), piece(12, KIND.haram, 'Temple Haram')] });
    const { html } = await render(verdict044({ checked: 11 }), p);
    expect(html).toMatch(/<button(?=[^>]*disabled="")[^>]*>Release 12 pieces into stock</);
    expect(html).toContain('Check every piece first. 1 still to check.');
    expect(html).toContain('11 of 12 pieces checked');
    expect(html).toContain('Keep checking');
  });
  it('QC permission: staff without QC see no Keep checking button, only why', async () => {
    const p = parcel(12, { pieces: [...TWELVE.slice(0, 11), piece(12, KIND.haram, 'Temple Haram')] });
    const { queries } = await parcelCache({ parcel: p, more: {} });
    const html = renderAs('Deepak Rao', 'staff', <MatchView parcel={p} verdict={verdict044({ checked: 11 })} />, { queries });
    expect(html).toContain('11 of 12 pieces checked');
    expect(html).not.toContain('Keep checking');
    expect(html).toContain(PARCEL_MESSAGES.qcNeedsQcStaff);
  });
  it('S5 AC3: a last-digit verdict names the gap and the ceiling and offers the release', async () => {
    const { html } = await render(verdict044({ verdict: 'last_digit', gapUnits: { gross: -4, stone: 0, net: -4 } }));
    expect(html).toContain('Off by the last digit only · 0.4 mg, inside the 0.65 mg the scales could cause');
    expect(html).toMatch(releaseButton);
  });
  it('EP-23-S15: an entered tag weight shows "Pieces + tag weight = tags total"; a mismatch of 50 units keeps the stopped notice and the owner button', async () => {
    const tagged = {
      pieces: { grossG: '485.4950', stoneG: '38.2000', netG: '447.2950' },
      tagWeight: { weightG: '0.0050', text: '5 mg', entered: true },
      tags: { grossG: '485.5000', stoneG: '38.2000', netG: '447.3000' },
    };
    const exact = await render(verdict044(tagged));
    expect(exact.html).toContain('Pieces 485.4950 g + tag weight 5 mg = 485.5000 g');
    expect(exact.html).not.toContain('Tag weight not entered');
    expect(exact.html).toContain(MATCH_MESSAGES.everythingMatches);
    const stopped = await render(
      mismatch044({ ...tagged, tags: { grossG: '485.5050', stoneG: '38.2000', netG: '447.3050' }, gapUnits: { gross: 50, stone: 0, net: 50 }, worstMg: '5 mg' }),
      parcel(),
      'owner',
    );
    expect(stopped.html).toContain('Pieces 485.4950 g + tag weight 5 mg = 485.5050 g');
    expect(stopped.html).toContain(MATCH_MESSAGES.stoppedNotice);
    expect(stopped.html).toContain("Open the owner&#x27;s screen");
  });
  it('EP-23-S15: with no tag weight an open parcel says so quietly and the release is not held back', async () => {
    const { html } = await render();
    expect(html).toContain('Tag weight not entered. Counted as 0.');
    expect(html).toMatch(releaseButton);
  });
  it('S6 AC5: a refusal shows the server sentence as sent', async () => {
    const { queries, fake } = await render();
    fake.on('releaseParcel', () => fail('rule_refused', MATCH_MESSAGES.weightsDisagree));
    const release = createActionController({ def: releaseParcel, api: fake.api, queries, newKey: () => 'k1' });
    const r = await release.run({ parcelId: 'BATCH-2026-044', version: 5 });
    expect(r).toMatchObject({ ok: false, message: 'The weights do not agree. Only the owner can clear this.' });
    expect(release.getSnapshot().refusal?.message).toBe(MATCH_MESSAGES.weightsDisagree);
  });
  it('a stopped parcel shows the owner the way to parcel-clear, and staff the re-check tag', async () => {
    const owner = await render(mismatch044(), parcel(), 'owner');
    expect(owner.html).toContain("Open the owner&#x27;s screen");
    const staff = await render(mismatch044({ resolution: 'rechecking', recheckTagNo: 'TAG-9108' }));
    expect(staff.html).not.toContain('Open the owner');
    expect(staff.html).toContain('Re-tag TAG-9108');
  });
  it('EP-24-S3 AC1, AC5: staff see "Stop the line" on an open parcel and the raised problem without a clear button', async () => {
    const stoppedBy = await render(verdict044({ status: 'stopped', openProblem: true }), parcel(), 'staff', { readProblemsOn: () => problemsOn(problem()) });
    stoppedBy.queries.subscribe(problemsOnQuery('parcel', 'BATCH-2026-044'), () => {});
    await flush();
    const html = renderAs('Rajesh Verma', 'staff', <MatchView parcel={parcel()} verdict={verdict044({ status: 'stopped', openProblem: true })} />, {
      queries: stoppedBy.queries,
    });
    expect(html).toContain('Stopped: Two kemp stones are loose.');
    expect(html).not.toContain('Clear it and start again');
    expect(html).toMatch(/<button[^>]*>.*Stop the line<\/button>/);
    const owner = renderAs('Sanjay Seth', 'owner', <MatchView parcel={parcel()} verdict={verdict044({ status: 'stopped', openProblem: true })} />, {
      queries: stoppedBy.queries,
    });
    expect(owner).toContain('Clear it and start again');
    const released = await render(verdict044({ status: 'released', releasedByName: 'Rajesh Verma', releasedAt: '2026-10-01T12:00:00.000Z' }));
    expect(released.html).not.toContain('Stop the line');
  });
  it('a released parcel says who released it and offers nothing to press', async () => {
    const { html } = await render(verdict044({ status: 'released', releasedByName: 'Rajesh Verma', releasedAt: '2026-10-01T12:00:00.000Z' }));
    expect(html).toContain('Released by Rajesh Verma');
    expect(html).not.toContain('into stock</button>');
  });
});
