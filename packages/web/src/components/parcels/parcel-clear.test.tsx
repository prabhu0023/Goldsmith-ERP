import { MATCH_MESSAGES } from '@goldsmith/shared';
import { describe, expect, it } from 'vitest';
import { createActionController } from '../../query/action-controller';
import { EVENT_QUERIES } from '../../query/event-query-map';
import { fail, flush, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { ownerAcceptLoss, ownerRecheckTag, ownerSendBack, type RecentGaps, recentGapsQuery, verdictQuery } from './match-queries';
import { problemsOnQuery } from '../problems/problem-queries';
import { problem, problemsOn } from '../problems/problem-test-support';
import { mismatch044 } from './match-test-support';
import { ClearView, GapsPanel, reasonReady } from './OwnerClearMismatch';
import { KIND, parcel044, parcelCache, piece } from './parcel-test-support';
const TWELVE = Array.from({ length: 12 }, (_, i) => piece(i + 1, KIND.haram, 'Temple Haram'));
const p044 = parcel044({ pieces: TWELVE, stage: 3, status: 'stopped' });
const SIX = [280, 330, 300, 290, 350, 310].map((u, i) => ({
  parcelId: `BATCH-2026-03${i}`,
  gapUnits: -u,
  gapG: `-0.0${u}`,
  gapMg: `${u / 10} mg`,
  releasedAt: `2026-09-2${i}T10:00:00.000Z`,
}));
const gaps = (over: Partial<RecentGaps> = {}): RecentGaps => ({
  ok: true,
  karigar: { id: 'KG-02', name: 'Mahesh Soni', specialty: 'Kundan and Polki' },
  goldIssuedG: '447.3000',
  todayUnits: -1380,
  todayMg: '138 mg',
  gaps: SIX,
  usual: { line: 'Today: 138 mg — over four times his usual.', notHisNormal: true },
  ...over,
});
const OK_ANSWERS = {
  listParcels: () => ok({ ok: true, items: [], nextCursor: null, pageSize: 50 }),
  readRailBadges: () => ok({ ok: true }),
  readKarigarRecentGaps: () => ok(gaps()),
};
async function render(v = mismatch044(), role: 'owner' | 'staff' = 'owner') {
  const { queries, fake, clock } = await parcelCache({ parcel: p044, more: { readParcelVerdict: () => ok({ ok: true, verdict: v }), ...OK_ANSWERS } });
  queries.subscribe(verdictQuery(p044.id), () => {});
  queries.subscribe(recentGapsQuery(p044.id), () => {});
  await flush();
  const name = role === 'owner' ? 'Sanjay Seth' : 'Rajesh Verma';
  const html = renderAs(name, role, <ClearView parcel={p044} verdict={v} gapsPanel={<GapsPanel gaps={gaps()} />} />, { queries });
  return { html, queries, fake, clock };
}
const enabled = (label: string) => new RegExp(`<button(?![^>]*disabled="")[^>]*>${label}<`);
const disabled = (label: string) => new RegExp(`<button(?=[^>]*disabled="")[^>]*>${label}<`);
describe('owner clears a mismatch (EP-23-S9, S10, S11, S13)', () => {
  it('kind difference: the owner\'s screen shows listed against tagged kinds when they differ, and no line when they are the same', async () => {
    const { html } = await render();
    expect(html).toContain('Listed: Temple Haram 4, Kundan Choker 4, Polki Kada · pair 2, Meenakari Pendant 2 · Tagged: Temple Haram 12');
    const same = [
      ...Array.from({ length: 4 }, (_, i) => piece(i + 1, KIND.haram, 'Temple Haram')),
      ...Array.from({ length: 4 }, (_, i) => piece(i + 5, KIND.choker, 'Kundan Choker')),
      ...Array.from({ length: 2 }, (_, i) => piece(i + 9, KIND.kada, 'Polki Kada · pair')),
      ...Array.from({ length: 2 }, (_, i) => piece(i + 11, KIND.pendant, 'Meenakari Pendant')),
    ];
    const v = mismatch044();
    const { queries } = await parcelCache({ parcel: p044 });
    const equal = renderAs('Sanjay Seth', 'owner', <ClearView parcel={parcel044({ pieces: same, stage: 3, status: 'stopped' })} verdict={v} gapsPanel={null} />, { queries });
    expect(equal).not.toContain('Listed:');
  });
  it('S9 AC1: "Send it back" sends the parcel at its version and refetches the verdict and the parcel', async () => {
    const { html, queries, fake } = await render();
    expect(html).toContain('BATCH-2026-044 will not add up');
    expect(html).toContain('Send the parcel back to Mahesh');
    expect(html).toContain('He finds the missing 138 mg and returns the parcel.');
    expect(html).toContain('All 12 pieces stay off the floor until he does.');
    expect(html).toMatch(enabled('Send it back'));
    fake.on('ownerSendBack', () => ok({ ok: true }));
    const back = createActionController({ def: ownerSendBack, api: fake.api, queries, newKey: () => 'k1' });
    expect((await back.run({ parcelId: 'BATCH-2026-044', version: 5 })).ok).toBe(true);
    await flush();
    expect(fake.callsOf('ownerSendBack')[0].input).toEqual({ parcelId: 'BATCH-2026-044', version: 5 });
    expect(fake.callsOf('readParcelVerdict')).toHaveLength(2);
    expect(fake.callsOf('readParcel')).toHaveLength(2);
  });
  it('S9 AC5: an open raised problem disables the three ways out with the screen sentence', async () => {
    const { html } = await render(mismatch044({ openProblem: true }));
    expect(html).toContain(MATCH_MESSAGES.clearProblemScreen);
    expect(html).toMatch(disabled('Send it back'));
    expect(html).toMatch(disabled('Send this tag back'));
    expect(html).toMatch(disabled('Release with the loss booked'));
  });
  it('EP-24-S9: with a raised problem open the owner reads it and clears it on this screen', async () => {
    const v = mismatch044({ openProblem: true });
    const { queries, fake } = await render(v);
    fake.on('readProblemsOn', () => problemsOn(problem()));
    queries.subscribe(problemsOnQuery('parcel', 'BATCH-2026-044'), () => {});
    await flush();
    const html = renderAs('Sanjay Seth', 'owner', <ClearView parcel={p044} verdict={v} gapsPanel={null} />, { queries });
    expect(html).toContain('Stopped: Two kemp stones are loose.');
    expect(html).toMatch(/<button[^>]*>Clear it and start again<\/button>/);
    expect(html.indexOf('Stopped: Two kemp')).toBeLessThan(html.indexOf(MATCH_MESSAGES.clearProblemScreen.slice(0, 20)));
  });
  it('after a send-back the three ways out are disabled with "This parcel was sent back; it is with the karigar."', async () => {
    const { html } = await render(mismatch044({ resolution: 'sent_back' }));
    expect(html).toContain(MATCH_MESSAGES.sentBack);
    expect(html).toMatch(disabled('Send it back'));
    expect(html).toMatch(disabled('Send this tag back'));
    expect(html).toMatch(disabled('Release with the loss booked'));
  });
  it('S9 AC3 screen: staff see the page read-only', async () => {
    const { html } = await render(mismatch044(), 'staff');
    expect(html).toContain('Only the owner can clear a parcel. This page is for reading.');
    expect(html).toContain('Nothing here can be done by staff.');
    expect(html).toMatch(disabled('Send it back'));
  });
  it('S10 AC1: "Point to a tag to redo" lists the parcel\'s 12 tags; the re-check sends the tag and version', async () => {
    const { html, queries, fake } = await render();
    expect(html).toContain('Have staff re-check a tag');
    expect(html).toContain('Often a single figure typed wrong closes the whole gap.');
    expect(html).toContain('The parcel stays stopped; only that tag reopens.');
    expect(html).toContain('Point to a tag to redo');
    expect(html.match(/<option value="TAG-91\d\d"/g)).toHaveLength(12);
    expect(html).toMatch(disabled('Send this tag back'));
    fake.on('ownerRecheckTag', () => ok({ ok: true }));
    const recheck = createActionController({ def: ownerRecheckTag, api: fake.api, queries, newKey: () => 'k1' });
    expect((await recheck.run({ parcelId: 'BATCH-2026-044', version: 5, tagNo: 'TAG-9108' })).ok).toBe(true);
    expect(fake.callsOf('ownerRecheckTag')[0].input).toEqual({ parcelId: 'BATCH-2026-044', version: 5, tagNo: 'TAG-9108' });
  });
  it('S11 AC2: the loss button waits for 3 trimmed characters; the server sentence is shown as sent', async () => {
    const { html, queries, fake } = await render();
    expect(html).toContain('Reason — why this loss is acceptable');
    expect(html).toContain('The parcel goes live and the loss is booked against Mahesh.');
    expect(html).toContain('Releasing a parcel that does not add up is logged against you, with your reason.');
    expect(html).toMatch(disabled('Release with the loss booked'));
    expect(reasonReady('ok')).toBe(false);
    expect(reasonReady('  ok  ')).toBe(false);
    expect(reasonReady('kemp stones lost in setting')).toBe(true);
    fake.on('ownerAcceptLoss', () => fail('rule_refused', MATCH_MESSAGES.lossReason));
    const loss = createActionController({ def: ownerAcceptLoss, api: fake.api, queries, newKey: () => 'k1' });
    const r = await loss.run({ parcelId: 'BATCH-2026-044', version: 5, reason: 'ok ' });
    expect(r).toMatchObject({ ok: false, message: 'Say why this loss is acceptable. It is kept against your name.' });
  });
  it('S13 AC1, AC2: the panel shows Mahesh with the six gaps newest first, the issued gold and the usual line', () => {
    const html = renderAs('Sanjay Seth', 'owner', <GapsPanel gaps={gaps()} />);
    expect(html).toContain('Is this like him?');
    expect(html).toContain('Mahesh Soni · KG-02');
    expect(html).toContain('Kundan and Polki · gold issued this job 447.3000 g');
    expect(html).toContain('His last 6 parcels, gold gap');
    const labels = [...html.matchAll(/>(\d+) mg</g)].map((m) => m[1]);
    expect(labels).toEqual(['28', '33', '30', '29', '35', '31']);
    expect(html).toContain('Today: 138 mg — over four times his usual.');
    expect(html).toContain(MATCH_MESSAGES.notHisNormal);
  });
  it('S13 AC3: a karigar with no released parcel reads "No earlier parcels to compare with."', () => {
    const none = gaps({ gaps: [], usual: { line: MATCH_MESSAGES.noEarlierParcels, notHisNormal: false } });
    const html = renderAs('Sanjay Seth', 'owner', <GapsPanel gaps={none} />);
    expect(html).toContain('No earlier parcels to compare with.');
    expect(html).not.toContain(MATCH_MESSAGES.notHisNormal);
  });
  it('S13 AC5: karigar_job.status_changed (sent after a release settles) refetches the open panel', async () => {
    const { queries, fake, clock } = await render();
    expect(fake.callsOf('readKarigarRecentGaps')).toHaveLength(1);
    queries.invalidate(EVENT_QUERIES['karigar_job.status_changed']({} as never, { userId: 'u-owner' }));
    await clock.advance(1000);
    expect(fake.callsOf('readKarigarRecentGaps')).toHaveLength(2);
    expect(recentGapsQuery('BATCH-2026-044', false).enabled).toBe(false);
  });
  it('a parcel that no longer has a gap is not waiting for the owner', async () => {
    const { html } = await render(mismatch044({ verdict: 'exact', status: 'open', gapUnits: { gross: 0, stone: 0, net: 0 } }));
    expect(html).toContain('BATCH-2026-044 is not waiting for you');
    expect(html).toContain('Open the match screen');
  });
  it('EP-23-S15: the owner sees the same pieces + tag weight breakdown that explains the gap', async () => {
    const v = mismatch044({
      pieces: { grossG: '485.4950', stoneG: '38.2000', netG: '447.2950' },
      tagWeight: { weightG: '0.0050', text: '5 mg', entered: true },
      tags: { grossG: '485.5000', stoneG: '38.2000', netG: '447.3000' },
    });
    const { html } = await render(v);
    expect(html).toContain('Pieces 485.4950 g + tag weight 5 mg = 485.5000 g');
    expect(html).toMatch(enabled('Send it back'));
    expect((await render()).html).not.toContain('Tag weight not entered');
  });
});
