import { JOB_MESSAGES } from '@goldsmith/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createActionController } from '../../query/action-controller';
import { OFFLINE_REASON } from '../../query/connection';
import { fail, flush, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { ActionError } from '../ui';
import { PhotoField } from './BenchUpdate';
import { GoldTab } from './GoldTab';
import { KarigarJobSheet } from './KarigarJobSheet';
import { KarigarPortal } from './KarigarPortal';
import { RaiseProblemForm } from './KarigarRaiseProblem';
import {
  GOLD_TOLERANCE_LINE,
  goldAcrossLine,
  myBenchQuery,
  myGoldQuery,
  myJobQuery,
  myProfileQuery,
  NO_GOLD,
  raiseMyProblem,
  saveMyJobNote,
  wastagePercent,
} from './karigar-queries';
import { MeTab, NOT_LINKED } from './MeTab';
import { myJob, offline, seeded, VIJAY } from './test-support';
const text = (html: string) => html.replace(/<[^>]+>/g, '').replaceAll('&#x27;', "'");
const vijay = (node: React.ReactNode, opts: Parameters<typeof renderAs>[3] = {}) => renderAs('Vijay Kumar', 'karigar', node, opts);
const pendant = myJob('MO-2026-118', { status: 'on_bench' });
const haram = myJob('MO-2026-122', { title: 'Temple Haram' });
const gold = (jobs: { jobId: string; withKarigarG: string }[], goldG = '186.4000') =>
  ok({
    ok: true,
    karigarId: 'KG-04',
    karigarName: 'Vijay Kumar',
    goldG,
    openJobs: jobs.length,
    jobs: jobs.map((j) => ({ ...j, issuedG: j.withKarigarG, returnedG: '0.0000' })),
  });
const twoJobs = gold([
  { jobId: 'MO-2026-118', withKarigarG: '108.0000' },
  { jobId: 'MO-2026-122', withKarigarG: '78.4000' },
]);
async function sheet(job = pendant, opts: Parameters<typeof renderAs>[3] = {}) {
  const { queries, fake } = await seeded([[myJobQuery(job.code), ok({ ok: true, job })]]);
  return { html: vijay(<KarigarJobSheet jobId={job.code} onBack={() => {}} />, { queries, ...opts }), queries, fake };
}
/** Every button, input and textarea is at least 56 px tall and no text is below 15 px. */
const expectPhoneSizes = (html: string) => {
  const tags = html.match(/<(input|button|textarea)\b[^>]*>/g) ?? [];
  expect(tags.length).toBeGreaterThan(0);
  for (const tag of tags) expect(tag).toMatch(/class="[^"]*\bmin-h-(14|24)\b/);
  expect(html).not.toMatch(/\btext-(xs|sm|\[1[0-4]px\])\b/);
};
describe('karigar Me tab (EP-16-S12, FU-031; EP-20-S2 AC5)', () => {
  it('Me tab: shows "Vijay Kumar · KG-04", phone, workshop, specialties, "0.8% wastage allowed" and finished jobs', async () => {
    const profile = { ...VIJAY, workshopLocation: 'Sowcarpet, Chennai', specialties: ['Temple', 'Antique'] };
    const { queries } = await seeded([[myProfileQuery, ok({ ok: true, profile })]]);
    const page = text(vijay(<MeTab />, { queries }));
    expect(page).toContain('Vijay Kumar · KG-04');
    expect(page).toContain('Phone9841011114');
    expect(page).toContain('WorkshopSowcarpet, Chennai');
    expect(page).toContain('Best atTemple, Antique');
    expect(page).toContain('0.8% wastage allowed');
    expect(page).toContain('Finished jobs14');
  });
  it('Me tab: an account with no linked record says so plainly, with no error', async () => {
    const { queries } = await seeded([[myProfileQuery, ok({ ok: true, profile: null })]]);
    const html = vijay(<MeTab />, { queries });
    expect(text(html)).toContain(NOT_LINKED);
    expect(html).not.toContain('role="alert"');
    expect(html).toContain('Sign out');
  });
  it('S2 AC5: the Me tab offers "Sign out" at phone size', async () => {
    const { queries } = await seeded([]);
    const html = vijay(<MeTab />, { queries });
    expect(html).toMatch(/<button[^>]*class="[^"]*min-h-14[^"]*"[^>]*>Sign out</);
    expectPhoneSizes(html);
  });
});
describe('karigar raise a problem (EP-20-S8)', () => {
  it('S8 AC1: an open job offers "Raise a problem"; sending it raises on the job and reads the sheet and bench again', async () => {
    const { html, queries, fake } = await sheet();
    expect(html).toMatch(/<button[^>]*>(?:<svg(?:(?!<\/svg>).)*<\/svg>)?Raise a problem</);
    fake.on('raiseProblem', () => ok({ ok: true, id: 'PR-102' }));
    const controller = createActionController({ def: raiseMyProblem, api: fake.api, queries, newKey: () => 'k1' });
    await controller.run({ targetKind: 'job', targetId: 'MO-2026-118', text: 'Two kemp stones are loose.' });
    await flush();
    expect(fake.callsOf('raiseProblem')[0].input).toEqual({ targetKind: 'job', targetId: 'MO-2026-118', text: 'Two kemp stones are loose.' });
    expect(fake.callsOf('readMyJob')).toHaveLength(2);
    const stopped = await sheet({ ...pendant, stopped: true });
    expect(stopped.html).toContain('This job is stopped. Only the owner can start it again.');
  });
  it('S8 AC2: "ok" is refused with "Say what is wrong." shown on the What is wrong field at 15 px', async () => {
    const { queries, fake } = await seeded([]);
    fake.on('raiseProblem', () => fail('validation', 'Say what is wrong.', { field: 'text' }));
    const controller = createActionController({ def: raiseMyProblem, api: fake.api, queries, newKey: () => 'k1' });
    await controller.run({ targetKind: 'job', targetId: 'MO-2026-118', text: 'ok' });
    const html = renderToStaticMarkup(
      <RaiseProblemForm text="ok" onText={() => {}} refusal={controller.getSnapshot().refusal} onSend={() => {}} onCancel={() => {}} />,
    );
    expect(html).toMatch(/What is wrong<\/span><textarea[^>]*>ok<\/textarea><span class="[^"]*text-\[15px\][^"]*">Say what is wrong\.<\/span>/);
    expect(html).not.toContain('role="alert"');
  });
  it('S8 AC1: the form is in the large layout: 56 px buttons, a tall text box and 15 px text', () => {
    const html = renderToStaticMarkup(<RaiseProblemForm text="" onText={() => {}} refusal={null} onSend={() => {}} onCancel={() => {}} />);
    expect(text(html)).toContain('The job stops. Only the owner can start it again.');
    expect(html).toContain('Send the problem');
    expectPhoneSizes(html);
  });
  it('S8 AC3: a stopped job has no button to clear it and every step is disabled', async () => {
    const { html } = await sheet({ ...pendant, stopped: true });
    const labels = [...html.matchAll(/<button(?![^>]*disabled="")[^>]*>((?:(?!<\/button>).)*)<\/button>/g)].map((m) => text(m[1]).trim());
    expect(labels).toEqual(['My jobs', 'Raise a problem']);
    expect(text(html).toLowerCase()).not.toMatch(/clear|start again|resume/);
  });
  it('S8 AC5: a handed-over job shows no "Raise a problem"; another karigar\'s job answers not found', async () => {
    const { html } = await sheet(myJob('MO-2026-118', { status: 'handed_over' }));
    expect(html).not.toContain('Raise a problem');
    const cancelled = await sheet(myJob('MO-2026-118', { cancelledAt: '2026-10-01T10:00:00.000Z' }));
    expect(cancelled.html).not.toContain('Raise a problem');
    const { queries, fake } = await seeded([]);
    fake.on('raiseProblem', () => fail('not_found', 'Job MO-2026-201 was not found.'));
    const controller = createActionController({ def: raiseMyProblem, api: fake.api, queries, newKey: () => 'k1' });
    await controller.run({ targetKind: 'job', targetId: 'MO-2026-201', text: 'Two kemp stones are loose.' });
    expect(renderToStaticMarkup(<ActionError refusal={controller.getSnapshot().refusal} size="karigar" />)).toContain('Job MO-2026-201 was not found.');
    expect(JOB_MESSAGES.handedOver).toBe('This job has already been handed over.');
  });
});
describe('karigar gold with me (EP-20-S9)', () => {
  it('S9 AC1: k-jobs reads "GOLD WITH ME 186.4000 g" and "across 2 jobs · 0.8% wastage allowed"', async () => {
    const { queries } = await seeded([
      [myBenchQuery, ok({ ok: true, jobs: [pendant, haram], finishedThisYear: 14 })],
      [myGoldQuery, twoJobs],
    ]);
    const page = text(vijay(<KarigarPortal />, { queries }));
    expect(page).toContain('GOLD WITH ME186.4000 g');
    expect(page).toContain('across 2 jobs · 0.8% wastage allowed');
    expect(wastagePercent(80)).toBe('0.8%');
    expect(wastagePercent(125)).toBe('1.25%');
    expect(wastagePercent(100)).toBe('1%');
    expect(wastagePercent(5)).toBe('0.05%');
    expect(goldAcrossLine(1, null)).toBe('across 1 job');
  });
  it('S9 AC2: the Gold tab lists each open job with its number, title and gold, with the 500 mg line beside the total', async () => {
    const { queries } = await seeded([
      [myBenchQuery, ok({ ok: true, jobs: [pendant, haram], finishedThisYear: 14 })],
      [myGoldQuery, twoJobs],
    ]);
    const page = text(vijay(<GoldTab />, { queries }));
    expect(page).toContain('Peacock Ruby PendantMO-2026-118108.0000 g');
    expect(page).toContain('Temple HaramMO-2026-12278.4000 g');
    expect(page).toContain(`186.4000 gacross 2 jobs · 0.8% wastage allowed${GOLD_TOLERANCE_LINE}`);
    expect(GOLD_TOLERANCE_LINE).toBe('You may be off by 500 mg either way');
  });
  it('S9 AC4: with no open jobs the Gold tab says "No gold with you right now."', async () => {
    const { queries } = await seeded([
      [myBenchQuery, ok({ ok: true, jobs: [], finishedThisYear: 14 })],
      [myGoldQuery, gold([], '0.0000')],
    ]);
    const html = vijay(<GoldTab />, { queries });
    expect(text(html)).toContain(NO_GOLD);
    expect(NO_GOLD).toBe('No gold with you right now.');
    expect(html).not.toMatch(/\btext-(xs|sm|\[1[0-4]px\])\b/);
  });
});
describe('karigar bench photo and note (EP-20-S10a)', () => {
  it('S10a AC1: an on-bench job offers "Take a photo of the bench" (back camera, images) and "Send the update"', async () => {
    const { html } = await sheet();
    const page = text(html);
    expect(page).toContain('Anything to tell the desk?');
    expect(page).toContain('Add a photo (optional)');
    expect(page).toContain('Take a photo of the bench');
    expect(html).toMatch(/<input type="file" accept="image\/\*" capture="environment"/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Send the update</);
    expect((page.match(/Anything to tell the desk\?/g) ?? []).length).toBe(1);
  });
  it('S10a AC1: the typed note goes through Update Job note and the sheet and bench are read again', async () => {
    const { queries, fake } = await seeded([[myBenchQuery, ok({ ok: true, jobs: [], finishedThisYear: 0 })]]);
    fake.on('updateJobNote', () => ok({ ok: true }));
    const controller = createActionController({ def: saveMyJobNote, api: fake.api, queries, newKey: () => 'k1' });
    await controller.run({ jobId: 'MO-2026-118', version: 3, benchNote: 'Kemp stones set deep as asked' });
    await flush();
    expect(fake.callsOf('updateJobNote')[0].input).toEqual({ jobId: 'MO-2026-118', version: 3, benchNote: 'Kemp stones set deep as asked' });
    expect(fake.callsOf('readMyBench')).toHaveLength(2);
  });
  it('S10a AC3: an upload refusal shows the server sentence under the photo button at 15 px', () => {
    const html = renderToStaticMarkup(<PhotoField error="The file is larger than 10 MB, the largest allowed." chosen="IMG_2041.jpg" onPick={() => {}} />);
    expect(html).toMatch(/<span class="[^"]*text-\[15px\][^"]*">The file is larger than 10 MB, the largest allowed\.<\/span>/);
  });
  it('S10a AC5: the photo button, the note field and Send the update are at least 56 px with 15 px text; offline they are disabled', async () => {
    const { html } = await sheet();
    const update = html.slice(html.indexOf('aria-label="Send the update"'));
    expectPhoneSizes(update);
    const off = await sheet(pendant, { connection: offline() });
    expect(off.html).toMatch(/<input type="file"[^>]*disabled=""/);
    expect(off.html).toContain(OFFLINE_REASON);
  });
  it('S10a: a ready, handed-over or stopped job offers no bench update', async () => {
    for (const job of [myJob('MO-2026-118', { status: 'ready' }), myJob('MO-2026-118', { status: 'handed_over' }), { ...pendant, stopped: true }]) {
      expect((await sheet(job)).html).not.toContain('Send the update');
    }
  });
});
