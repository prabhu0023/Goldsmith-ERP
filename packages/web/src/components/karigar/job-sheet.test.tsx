import { JOB_MESSAGES } from '@goldsmith/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createActionController } from '../../query/action-controller';
import { OFFLINE_REASON } from '../../query/connection';
import { fail, flush, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { ActionError } from '../ui';
import { HANDED_OVER_SENTENCE, KarigarJobSheet } from './KarigarJobSheet';
import {
  acceptMyJob,
  acceptRequest,
  handOverMyJob,
  markMyJobReady,
  type MyJob,
  myBenchQuery,
  myJobQuery,
  PICK_DELIVERY_DATE,
  referenceImageQuery,
  startMyJob,
  toleranceLabel,
} from './karigar-queries';
import { problemsOnQuery } from '../problems/problem-queries';
import { problem, problemsOn } from '../problems/problem-test-support';
import { myJob, offline, seeded } from './test-support';
const text = (html: string) => html.replace(/<[^>]+>/g, '').replaceAll('&#x27;', "'");
/** The opening tag of the button whose label is `label`. */
const button = (html: string, label: string) => new RegExp(`<button[^>]*>(?:<svg(?:(?!</svg>).)*</svg>)?${label}<`).exec(html)?.[0] ?? '';
const enabled = (html: string, label: string) => {
  const tag = button(html, label);
  expect(tag, label).not.toBe('');
  return !tag.includes('disabled=""');
};
async function sheet(job: MyJob, opts: Parameters<typeof renderAs>[3] = {}, extra: Parameters<typeof seeded>[0] = []) {
  const { queries, fake } = await seeded([[myJobQuery(job.code), ok({ ok: true, job })], ...extra]);
  const html = renderAs('Lakshmi Devi', 'karigar', <KarigarJobSheet jobId={job.code} onBack={() => {}} />, { queries, ...opts });
  return { html, queries, fake };
}
const STEPS = ['Gold received', 'Working on it', 'Ready for checking', 'Sent to the showroom'];
describe('karigar job sheet (EP-20-S3 to S6)', () => {
  it('S3 AC2: the sheet shows the weights, ± 500 mg, the reference image with See bigger, the status chip and the desk note', async () => {
    const job = myJob('MO-2026-118', { referenceImageKey: 'FILE-2026-00007', brief: 'Keep the ruby centred.' });
    const links = ok({ ok: true, links: [{ fileId: 'FILE-2026-00007', size: 'display', url: 'https://files.test/FILE-2026-00007/display?sig=1', expiresAt: '2026-10-02T00:10:00.000Z' }] });
    const { html, fake } = await sheet(job, {}, [[referenceImageQuery('FILE-2026-00007'), links]]);
    const page = text(html);
    expect(page).toContain('Finished piece must weigh18.2000 g');
    expect(page).toContain('Gold inside it, after stones15.1000 g');
    expect(page).toContain('Allowed to be off by± 500 mg');
    expect(html).toContain('src="https://files.test/FILE-2026-00007/display?sig=1"');
    expect(page).toContain('See bigger');
    expect(page).toContain('Accepted');
    expect(page).toContain('Note from the desk: Keep the ruby centred.');
    expect(fake.callsOf('readFileLinks')[0].input).toEqual({ files: [{ fileId: 'FILE-2026-00007', size: 'display' }] });
    expect(toleranceLabel('0.0125')).toBe('± 12.5 mg');
  });
  it('S3 AC2: a job without a reference image asks for no link', async () => {
    const { html, fake } = await sheet(myJob('MO-2026-118'));
    expect(html).not.toContain('See bigger');
    expect(fake.callsOf('readFileLinks')).toHaveLength(0);
  });
  it('S4 AC1: on a sent job the date starts at the due date and "The desk asked for 17 Nov." shows under the button', async () => {
    const job = myJob('MO-2026-119', { status: 'sent', dueDate: '2026-11-17', agreedDate: '2026-11-17' });
    const { html } = await sheet(job);
    expect(html).toMatch(/<input type="date"[^>]*value="2026-11-17"/);
    expect(html.indexOf('Accept this job')).toBeLessThan(html.indexOf('The desk asked for 17 Nov.'));
    expect(html).not.toContain('Where is it now?');
  });
  it('S4 AC3: with the date cleared, Accept shows "Pick the date you will deliver by." and sends nothing', () => {
    const job = myJob('MO-2026-119', { status: 'sent' });
    expect(acceptRequest(job, '')).toEqual({ error: PICK_DELIVERY_DATE });
    expect(PICK_DELIVERY_DATE).toBe('Pick the date you will deliver by.');
    expect(acceptRequest(job, '2026-11-16')).toEqual({ input: { jobId: 'MO-2026-119', version: 3, confirmedDate: '2026-11-16' } });
  });
  it('S4 AC4: a refusal (already accepted, past date) is the server sentence at 15 px', async () => {
    const { queries, fake } = await seeded([]);
    fake.on('acceptJob', () => fail('conflict', JOB_MESSAGES.alreadyAccepted));
    const controller = createActionController({ def: acceptMyJob, api: fake.api, queries, newKey: () => 'k1' });
    await controller.run({ jobId: 'MO-2026-119', version: 3, confirmedDate: '2026-11-16' });
    const html = renderToStaticMarkup(<ActionError refusal={controller.getSnapshot().refusal} size="karigar" />);
    expect(html).toContain('This job has already been accepted.');
    expect(html).toContain('text-[15px]');
  });
  it('S4 AC5: a stopped sent job offers no Accept and shows the stopped notice', async () => {
    const { html } = await sheet(myJob('MO-2026-119', { status: 'sent', stopped: true }));
    expect(html).not.toContain('Accept this job');
    expect(html).toContain('This job is stopped. Only the owner can start it again.');
  });
  it('S5 AC1: on the bench, "Working on it" is ticked and only "Ready for checking" can be pressed', async () => {
    const { html } = await sheet(myJob('MO-2026-119', { status: 'on_bench' }));
    expect(STEPS.map((s) => enabled(html, s))).toEqual([false, false, true, false]);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*><svg[^>]*text-live[^>]*>(?:(?!<\/svg>).)*<\/svg>Working on it</);
    expect(html).toContain('Anything to tell the desk?');
  });
  it('S5 AC3: on an accepted job only "Working on it" can be pressed, and a ready request is refused with the sentence', async () => {
    const { html, queries, fake } = await sheet(myJob('MO-2026-119', { status: 'accepted' }));
    expect(STEPS.map((s) => enabled(html, s))).toEqual([false, true, false, false]);
    fake.on('markJobReady', () => fail('conflict', JOB_MESSAGES.workFirst));
    const controller = createActionController({ def: markMyJobReady, api: fake.api, queries, newKey: () => 'k1' });
    await controller.run({ jobId: 'MO-2026-119', version: 3 });
    expect(renderToStaticMarkup(<ActionError refusal={controller.getSnapshot().refusal} size="karigar" />)).toContain('Mark it as being worked on first.');
  });
  it('S5 AC4: a stopped job has every step disabled and the stopped notice', async () => {
    const { html } = await sheet(myJob('MO-2026-118', { status: 'on_bench', stopped: true }));
    expect(STEPS.map((s) => enabled(html, s))).toEqual([false, false, false, false]);
    expect(html).toContain('This job is stopped. Only the owner can start it again.');
    expect(html).toContain('Stopped');
  });
  it('S5 AC5: every button and input is at least 56 px tall and no text is below 15 px', async () => {
    const job = myJob('MO-2026-119', { status: 'accepted', brief: 'Clasp at the back.' });
    for (const html of [(await sheet(job)).html, (await sheet({ ...job, status: 'sent' })).html]) {
      const tags = html.match(/<(input|button|textarea)\b[^>]*>/g) ?? [];
      expect(tags.length).toBeGreaterThanOrEqual(3);
      for (const tag of tags) expect(tag).toMatch(/class="[^"]*\bmin-h-(14|24)\b/);
      expect(html).not.toMatch(/\btext-(xs|sm|\[1[0-4]px\])\b/);
    }
  });
  it('S5 AC2, S6: the note goes with the step; each step reads the bench, the sheet, the job list and the gold again', async () => {
    const { queries, fake } = await seeded([[myBenchQuery, ok({ ok: true, jobs: [], finishedThisYear: 0 })]]);
    fake.on('startJob', () => ok({ ok: true }));
    const controller = createActionController({ def: startMyJob, api: fake.api, queries, newKey: () => 'k1' });
    await controller.run({ jobId: 'MO-2026-119', version: 3, benchNote: 'Clasp fitted, polishing tomorrow' });
    await flush();
    expect(fake.callsOf('startJob')[0].input).toEqual({ jobId: 'MO-2026-119', version: 3, benchNote: 'Clasp fitted, polishing tomorrow' });
    expect(fake.callsOf('readMyBench')).toHaveLength(2);
    for (const def of [acceptMyJob, startMyJob, markMyJobReady, handOverMyJob]) {
      expect(def.affects?.({} as never, undefined).map((r) => r.op)).toEqual(['readMyBench', 'readMyJob', 'listMyJobs', 'readGoldWithKarigar']);
    }
  });
  it('S6 AC1: a ready job offers "Sent to the showroom"; it sends the job and its version', async () => {
    const { html, queries, fake } = await sheet(myJob('MO-2026-119', { status: 'ready' }));
    expect(STEPS.map((s) => enabled(html, s))).toEqual([false, false, false, true]);
    expect(html).not.toContain('Anything to tell the desk?');
    fake.on('handOver', () => ok({ ok: true, id: 'BATCH-2026-001' }));
    const controller = createActionController({ def: handOverMyJob, api: fake.api, queries, newKey: () => 'k1' });
    const answer = await controller.run({ jobId: 'MO-2026-119', version: 3 });
    expect(answer).toMatchObject({ ok: true, data: { id: 'BATCH-2026-001' } });
    expect(fake.callsOf('handOver')[0].opts?.idempotencyKey).toBe('k1');
  });
  it('S6 AC1: after the hand-over the sheet says "Sent. The desk will weigh it when it arrives." and no step is offered', async () => {
    const { html } = await sheet(myJob('MO-2026-119', { status: 'handed_over' }));
    expect(html).toContain(HANDED_OVER_SENTENCE);
    expect(HANDED_OVER_SENTENCE).toBe('Sent. The desk will weigh it when it arrives.');
    expect(STEPS.map((s) => enabled(html, s))).toEqual([false, false, false, false]);
  });
  it('epic AC3: with no signal the next step and Accept are disabled with the reason, and nothing is sent', async () => {
    const connection = offline();
    const bench = await sheet(myJob('MO-2026-119', { status: 'on_bench' }), { connection });
    expect(enabled(bench.html, 'Ready for checking')).toBe(false);
    expect(bench.html).toContain(OFFLINE_REASON);
    const sent = await sheet(myJob('MO-2026-120', { status: 'sent' }), { connection });
    expect(enabled(sent.html, 'Accept this job')).toBe(false);
    expect(sent.fake.callsOf('acceptJob')).toHaveLength(0);
  });
  it('EP-24-S5, S9: a stopped job shows the problem under the stopped sentence, with no button to clear it', async () => {
    const job = myJob('MO-2026-118', { status: 'on_bench', stopped: true });
    const raised = problem({
      id: 'PR-101',
      targetKind: 'job',
      targetId: 'MO-2026-118',
      raisedByName: 'Vijay Kumar',
      raisedByRole: 'karigar',
      title: 'Vijay Kumar stopped his own job MO-2026-118',
    });
    const { html } = await sheet(job, {}, [[problemsOnQuery('job', 'MO-2026-118'), problemsOn(raised)]]);
    expect(text(html)).toContain('Stopped: Two kemp stones are loose.');
    expect(text(html).indexOf(JOB_MESSAGES.stopped)).toBeLessThan(text(html).indexOf('Stopped: Two kemp'));
    expect(html).not.toContain('Clear it and start again');
  });
});
