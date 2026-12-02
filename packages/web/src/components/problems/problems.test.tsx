import { PROBLEM_MESSAGES, STOP_THE_LINE_WORDS } from '@goldsmith/shared';
import { describe, expect, it } from 'vitest';
import { createActionController } from '../../query/action-controller';
import { createQueryClient, defineQuery } from '../../query/query-client';
import { fakeApi, fakeTimers, fail, flush, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { OpenProblemCards } from './OpenProblemCards';
import { ProblemBanner } from './ProblemBanner';
import { clearProblemAction, problemsOnQuery, raiseProblemAction, shopHhmm } from './problem-queries';
import { problem, problemsOn } from './problem-test-support';
import { StopTheLine, StopTheLineForm, stopHeader } from './StopTheLine';
const text = (html: string) => html.replace(/<[^>]+>/g, '').replaceAll('&#x27;', "'").replaceAll('&quot;', '"');
const OPEN = defineQuery({ op: 'listOpenProblems', input: {} });
async function cache(answers: Record<string, () => ReturnType<typeof ok>>, defs: ReturnType<typeof defineQuery>[]) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  for (const [op, fn] of Object.entries(answers)) fake.on(op, fn);
  for (const def of defs) queries.subscribe(def, () => {});
  await flush();
  return { queries, fake };
}
const onParcel = () => cache({ readProblemsOn: () => problemsOn(problem()) }, [problemsOnQuery('parcel', 'BATCH-2026-044')]);
const clearButton = /<button[^>]*>Clear it and start again<\/button>/;
describe('stop the line composer (EP-24-S3, S4, BR-24-2)', () => {
  it('S3: the composer uses the words of mockup 13 and names the parcel and its pieces', () => {
    const html = renderAs(
      'Rajesh Verma',
      'staff',
      <StopTheLineForm targetKind="parcel" targetId="BATCH-2026-044" pieces={12} text="" onText={() => {}} refusal={null} onSend={() => {}} onCancel={() => {}} />,
    );
    expect(text(html)).toContain('Stop the line · BATCH-2026-044 · 12 pieces');
    for (const words of [STOP_THE_LINE_WORDS.nothingMoves, STOP_THE_LINE_WORDS.question, STOP_THE_LINE_WORDS.send, STOP_THE_LINE_WORDS.cancel]) {
      expect(text(html)).toContain(words);
    }
    expect(stopHeader({ targetKind: 'piece', targetId: 'TAG-8802', pieces: 3 })).toBe('Stop the line · TAG-8802');
    expect(stopHeader({ targetKind: 'parcel', targetId: 'BATCH-2026-044', pieces: 1 })).toBe('Stop the line · BATCH-2026-044 · 1 piece');
  });
  it('S3 AC2, S4 AC5: "ok" is refused with the server\'s "Say what is wrong." and the typed text is kept', async () => {
    const { queries, fake } = await cache({}, []);
    fake.on('raiseProblem', () => fail('validation', PROBLEM_MESSAGES.sayWhatIsWrong, { field: 'text' }));
    const raise = createActionController({ def: raiseProblemAction, api: fake.api, queries, newKey: () => 'k1' });
    await raise.run({ targetKind: 'parcel', targetId: 'BATCH-2026-044', text: 'ok' });
    const html = renderAs(
      'Rajesh Verma',
      'staff',
      <StopTheLineForm targetKind="parcel" targetId="BATCH-2026-044" text="ok" onText={() => {}} refusal={raise.getSnapshot().refusal} onSend={() => {}} onCancel={() => {}} />,
    );
    expect(html).toContain('role="alert"');
    expect(text(html)).toContain('Say what is wrong.');
    expect(html).toMatch(/<textarea[^>]*>ok<\/textarea>/);
  });
  it('S3 AC1: a raise sends the target and the text and refetches the banners, the cards and the parcel', async () => {
    const { queries, fake } = await cache(
      { readProblemsOn: () => problemsOn(), listOpenProblems: () => ok({ ok: true, items: [], nextCursor: null, pageSize: 50 }) },
      [problemsOnQuery('parcel', 'BATCH-2026-044'), OPEN],
    );
    fake.on('raiseProblem', () => ok({ ok: true, id: 'PR-102' }));
    const raise = createActionController({ def: raiseProblemAction, api: fake.api, queries, newKey: () => 'k1' });
    expect((await raise.run({ targetKind: 'parcel', targetId: 'BATCH-2026-044', text: 'Two kemp stones are loose.' })).ok).toBe(true);
    await flush();
    expect(fake.callsOf('raiseProblem')[0].input).toEqual({ targetKind: 'parcel', targetId: 'BATCH-2026-044', text: 'Two kemp stones are loose.' });
    expect(fake.callsOf('readProblemsOn')).toHaveLength(2);
    expect(fake.callsOf('listOpenProblems')).toHaveLength(2);
  });
  it('the closed composer is one "Stop the line" button', () => {
    const html = renderAs('Rajesh Verma', 'staff', <StopTheLine targetKind="piece" targetId="TAG-8802" />);
    expect(html).toMatch(/<button[^>]*>.*Stop the line<\/button>/);
    expect(html).not.toContain('<textarea');
  });
});
describe('problem banner (EP-24-S8 AC4, S9)', () => {
  it('S9 AC1: staff read the problem, who raised it and when, with no button to clear it', async () => {
    const { queries } = await onParcel();
    const html = renderAs('Rajesh Verma', 'staff', <ProblemBanner targetKind="parcel" targetId="BATCH-2026-044" />, { queries });
    expect(text(html)).toContain('Stopped: Two kemp stones are loose.');
    expect(text(html)).toContain('Rajesh Verma · Staff · 1 Oct 2026, 08:40 IST');
    expect(text(html)).toContain('Only the owner can start it again.');
    expect(html).not.toMatch(clearButton);
  });
  it('S9: the owner gets "Clear it and start again"; the clear refetches the banner, the cards and the karigar\'s sheet', async () => {
    const { queries, fake } = await onParcel();
    const html = renderAs('Sanjay Seth', 'owner', <ProblemBanner targetKind="parcel" targetId="BATCH-2026-044" />, { queries });
    expect(html).toMatch(clearButton);
    expect(text(html)).toContain('Only you can start it again.');
    fake.on('clearProblem', () => ok({ ok: true }));
    const clear = createActionController({ def: clearProblemAction, api: fake.api, queries, newKey: () => 'k1' });
    expect((await clear.run({ problemId: 'PR-102' })).ok).toBe(true);
    await flush();
    expect(fake.callsOf('clearProblem')[0].input).toEqual({ problemId: 'PR-102' });
    expect(fake.callsOf('readProblemsOn')).toHaveLength(2);
    expect(clearProblemAction.kind === 'ops' && clearProblemAction.affects?.({ problemId: 'PR-102' }, undefined).map((r) => r.op)).toEqual(
      expect.arrayContaining(['readProblemsOn', 'listOpenProblems', 'readParcel', 'readPiece', 'readMyJob', 'readMyBench']),
    );
  });
  it('S9 AC1: a refused clear shows the server\'s sentence', async () => {
    const { queries, fake } = await onParcel();
    fake.on('clearProblem', () => fail('forbidden', PROBLEM_MESSAGES.onlyOwnerClears));
    const clear = createActionController({ def: clearProblemAction, api: fake.api, queries, newKey: () => 'k1' });
    expect(await clear.run({ problemId: 'PR-102' })).toMatchObject({ ok: false, message: 'Only the owner can clear a problem.' });
  });
  it('nothing shows without an open problem', async () => {
    const { queries } = await cache({ readProblemsOn: () => problemsOn() }, [problemsOnQuery('piece', 'TAG-8802')]);
    expect(renderAs('Sanjay Seth', 'owner', <ProblemBanner targetKind="piece" targetId="TAG-8802" />, { queries })).toBe('');
  });
});
describe('owner cards (EP-24-S8)', () => {
  it('S8 AC1, AC2: oldest first, the card title, the quoted text, the raised line in shop time and "Clear it and start again"', async () => {
    const vijay = problem({
      id: 'PR-101',
      targetKind: 'job',
      targetId: 'MO-2026-118',
      raisedByName: 'Vijay Kumar',
      raisedByRole: 'karigar',
      raisedAt: '2026-10-01T03:10:00.000Z',
      title: 'Vijay Kumar stopped his own job MO-2026-118',
    });
    const rajesh = problem({ raisedAt: '2026-10-01T05:00:00.000Z' });
    const { queries } = await cache({ listOpenProblems: () => ok({ ok: true, items: [vijay, rajesh], nextCursor: null, pageSize: 50 }) }, [OPEN]);
    const html = text(renderAs('Sanjay Seth', 'owner', <OpenProblemCards />, { queries }));
    expect(html).toContain('Vijay Kumar stopped his own job MO-2026-118');
    expect(html).toContain('“Two kemp stones are loose.”');
    expect(html).toContain('Raised from the bench 08:40');
    expect(html).toContain('Rajesh Verma stopped BATCH-2026-044');
    expect(html).toContain('Raised 10:30');
    expect(html.indexOf('Vijay Kumar stopped')).toBeLessThan(html.indexOf('Rajesh Verma stopped'));
    expect(html.match(/Clear it and start again/g)).toHaveLength(2);
    expect(shopHhmm('2026-10-01T18:40:00.000Z')).toBe('00:10');
  });
  it('S8 AC3: no open problem gives no card', async () => {
    const { queries } = await cache({ listOpenProblems: () => ok({ ok: true, items: [], nextCursor: null, pageSize: 50 }) }, [OPEN]);
    expect(text(renderAs('Sanjay Seth', 'owner', <OpenProblemCards />, { queries }))).not.toContain('stopped');
  });
});
