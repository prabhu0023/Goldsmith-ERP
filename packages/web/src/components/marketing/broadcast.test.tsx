import { describe, expect, it } from 'vitest';
import { createActionController } from '../../query/action-controller';
import { createQueryClient, defineQuery } from '../../query/query-client';
import type { QueryDef } from '../../query/query-client';
import { fail, fakeApi, fakeTimers, flush, networkFail, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { BroadcastScreen, PickerRow, PiecePicker, SendCard, StatusPanel, TemplateField, WhoHearsIt } from './Broadcast';
import {
  type AudienceCount,
  type BroadcastDraft,
  type BroadcastPreview,
  type BroadcastStatus,
  type BroadcastTemplate,
  type ShareablePiece,
  ageingDraftAction,
  arrivedFromAgeingAlert,
  attachedLine,
  audienceLine,
  audienceQuery,
  cancelScheduleAction,
  chipLabel,
  deliveredLine,
  draftQuery,
  droppedTags,
  latestBroadcastQuery,
  goingToLine,
  leftOutLine,
  pickerInput,
  previewQuery,
  removalLine,
  repliedLine,
  scheduleBroadcastAction,
  sendBroadcastAction,
  statusQuery,
  templatesQuery,
  updateDraftAction,
} from './broadcast-queries';
import { photoLinksQuery } from '../stock/stock-queries';

const BC = 'BC-2026-0001';
const audiences = (over: Partial<Record<string, Partial<AudienceCount>>> = {}): AudienceCount[] =>
  [
    { audience: 'All', reachable: 310, skipped: 4 },
    { audience: 'VIP Bridal', reachable: 86, skipped: 0 },
    { audience: 'High net worth', reachable: 142, skipped: 0 },
    { audience: 'Regular', reachable: 140, skipped: 2 },
    { audience: 'Wholesale', reachable: 0, skipped: 0 },
  ].map((a) => ({ ...a, ...over[a.audience] })) as AudienceCount[];
const audienceAnswer = (rows = audiences()) => ok({ ok: true, audiences: rows, selected: null });
const template = (over: Partial<BroadcastTemplate> = {}): BroadcastTemplate => ({
  id: 'festive',
  label: 'Festive preview',
  text: 'Namaste {name}, our Deepavali bridal collection is now in the showroom.',
  approval: 'approved',
  approvalLine: 'Approved by WhatsApp',
  selectable: true,
  ...over,
});
const templates = [
  template(),
  template({ id: 'new', label: 'New arrivals', text: 'Namaste {name}, new pieces have arrived.', approval: 'pending', approvalLine: 'Waiting for WhatsApp approval' }),
  template({ id: 'blank', label: 'Blank', text: '', approval: 'not_registered', approvalLine: 'Waiting for WhatsApp approval', selectable: false }),
];
const piece = (n: number, over: Partial<BroadcastDraft['pieces'][number]> = {}): BroadcastDraft['pieces'][number] => ({
  id: `TAG-884${n}`,
  name: `Temple haram ${n}`,
  purity: '22K',
  pureGoldG: `${10 + n}.2500`,
  photoFileId: `FILE-2026-0000${n}`,
  status: 'in_stock',
  ...over,
});
const draft = (over: Partial<BroadcastDraft> = {}): BroadcastDraft => ({
  ok: true,
  id: BC,
  status: 'draft',
  version: 3,
  audience: 'VIP Bridal',
  template: template(),
  text: template().text,
  pieces: [],
  totalPureGoldG: '0.0000',
  scheduledFor: null,
  ...over,
});
const preview = (over: Partial<BroadcastPreview> = {}): BroadcastPreview => ({
  ok: true,
  senderName: 'Jai Gulab Dev Jewellers',
  text: 'Namaste Meera, our Deepavali bridal collection is now in the showroom.',
  firstName: 'Meera',
  reachable: 86,
  hasPieces: false,
  waitingForApproval: false,
  nobodyWillReceive: false,
  ...over,
});
const status = (over: Partial<BroadcastStatus> = {}): BroadcastStatus => ({
  ok: true,
  status: 'sent',
  recipientCount: 90,
  skippedCount: 2,
  sent: 88,
  delivered: 84,
  opened: 61,
  replied: 16,
  failed: 0,
  failedReasons: [],
  replies: [],
  ...over,
});
const shareable = (n: number): ShareablePiece => ({
  id: `TAG-884${n}`,
  name: `Temple haram ${n}`,
  purity: '22K',
  style: 'Temple',
  collection: 'Bridal',
  pureGoldG: `${10 + n}.2500`,
  photoFileId: `FILE-2026-0000${n}`,
  status: 'in_stock',
});
const page = (items: ShareablePiece[], nextCursor: string | null = null) => ok({ ok: true, items, nextCursor, pageSize: 20 });
const links = (ids: string[]) => ok({ ok: true, links: ids.map((fileId) => ({ fileId, size: 'thumbnail', url: `https://files.test/${fileId}.jpg`, expiresAt: '2026-11-21T00:00:00.000Z' })) });
/** A cache whose reads have been answered before the screen renders. */
async function cacheWith(answers: Array<[QueryDef, ReturnType<typeof ok>]>) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  for (const [def, answer] of answers) {
    fake.on(def.op, (input) => (JSON.stringify(input) === JSON.stringify(def.input) ? answer : fail('not_found', 'not seeded')));
    queries.subscribe(def, () => {});
  }
  await flush();
  return { queries, fake };
}
const PRICE_WORDS = [/₹/, /\bRs\b/, /rupee/i, /price/i];
const expectNoPrice = (html: string) => {
  for (const word of PRICE_WORDS) expect(html).not.toMatch(word);
};

describe('who hears it (EP-34-S3)', () => {
  it('AC1, AC2, AC5: one chip per stored group and Everyone with the server count, the line for the chosen chip, and no extra G19 chips', async () => {
    const { queries } = await cacheWith([[audienceQuery, audienceAnswer()]]);
    const html = renderAs('Rajesh Verma', 'staff', <WhoHearsIt audience="VIP Bridal" disabled={false} onPick={() => {}} />, { queries });
    for (const text of ['Everyone · 310', 'VIP Bridal · 86', 'High net worth · 142', 'Regular · 140', 'Wholesale · 0', '86 customers · all opted in to WhatsApp']) {
      expect(html).toContain(text);
    }
    expect(html).toMatch(/aria-checked="true"[^>]*>VIP Bridal · 86</);
    for (const text of ['Collectors', 'Bought in last 6 months', '+ add a filter']) expect(html).not.toContain(text);
    expectNoPrice(html);
  });
  it('AC3: a group with skipped customers reads the skipped line', async () => {
    const { queries } = await cacheWith([[audienceQuery, audienceAnswer()]]);
    const html = renderAs('Rajesh Verma', 'staff', <WhoHearsIt audience="Regular" disabled={false} onPick={() => {}} />, { queries });
    expect(html).toContain('140 customers opted in · 2 skipped, not opted in');
    expect(audienceLine(86, 0)).toBe('86 customers · all opted in to WhatsApp');
    expect(audienceLine(1, 0)).toBe('1 customer · all opted in to WhatsApp');
    expect(audienceLine(140, 2)).toBe('140 customers opted in · 2 skipped, not opted in');
    expect(audienceLine(0, 0)).toBe('Nobody opted-in is in that audience.');
    expect(chipLabel('VIP Bridal', 86)).toBe('VIP Bridal · 86');
    expect(chipLabel('All', 310)).toBe('Everyone · 310');
  });
  it('AC4: loading says so and a failed read offers Try again, never a zero', async () => {
    expect(renderAs('Rajesh Verma', 'staff', <WhoHearsIt audience={null} disabled={false} onPick={() => {}} />)).toContain('Loading the audience counts…');
    const { queries } = await cacheWith([[audienceQuery, networkFail()]]);
    const html = renderAs('Rajesh Verma', 'staff', <WhoHearsIt audience={null} disabled={false} onPick={() => {}} />, { queries });
    expect(html).toContain('Try again');
    expect(html).not.toContain('· 0');
  });
  it('the screen with no draft shows the chips with none chosen and the template and pieces waiting for an audience', async () => {
    const { queries } = await cacheWith([
      [audienceQuery, audienceAnswer()],
      [templatesQuery, ok({ ok: true, items: templates })],
    ]);
    const html = renderAs('Rajesh Verma', 'staff', <BroadcastScreen />, { queries });
    expect(html).not.toContain('aria-checked="true"');
    expect(html).toContain('Pick who hears it first.');
    expect(html).not.toContain('Simulate a customer reply');
    expectNoPrice(html);
  });
});

describe('templates and the message (EP-34-S4)', () => {
  it('AC1, AC2, AC3, AC5: the list comes from the server, an unapproved template says it is waiting, Blank is listed and cannot be picked', async () => {
    const { queries } = await cacheWith([[templatesQuery, ok({ ok: true, items: templates })]]);
    const html = renderAs('Rajesh Verma', 'staff', <TemplateField templateId="new" disabled={false} onPick={() => {}} />, { queries });
    for (const text of ['Festive preview', 'New arrivals', 'Blank (cannot be sent)', 'Waiting for WhatsApp approval']) expect(html).toContain(text);
    expect(html).toMatch(/<option[^>]*disabled=""[^>]*>Blank \(cannot be sent\)</);
    expect(html).not.toMatch(/<option[^>]*disabled=""[^>]*>Festive preview</);
  });
  it('the message is the template text, read-only, with the {name} line', async () => {
    const { queries } = await cacheWith([
      [draftQuery(BC), ok(draft())],
      [previewQuery(BC), ok(preview())],
      [audienceQuery, audienceAnswer()],
      [templatesQuery, ok({ ok: true, items: templates })],
    ]);
    const html = renderAs('Rajesh Verma', 'staff', <BroadcastScreen initialDraftId={BC} />, { queries });
    expect(html).toContain('Namaste {name}, our Deepavali bridal collection is now in the showroom.');
    expect(html).toContain('{name} is filled in per person.');
    expect(html).not.toContain('<textarea');
    expect(html).toContain('Approved by WhatsApp');
  });
});

describe('attach pieces (EP-34-S5)', () => {
  const three = [piece(1), piece(2), piece(3)];
  it('AC1, AC2: three attached read "3 attached" with a remove button, the tag and the pure gold to four decimals', async () => {
    const files = three.map((p) => p.photoFileId as string);
    const { queries } = await cacheWith([
      [draftQuery(BC), ok(draft({ pieces: three, totalPureGoldG: '36.7500' }))],
      [previewQuery(BC), ok(preview({ hasPieces: true }))],
      [audienceQuery, audienceAnswer()],
      [templatesQuery, ok({ ok: true, items: templates })],
      [photoLinksQuery(files, 'thumbnail'), links(files)],
    ]);
    const html = renderAs('Rajesh Verma', 'staff', <BroadcastScreen initialDraftId={BC} />, { queries });
    expect(html).toContain('3 attached');
    expect(html).toContain('aria-label="Remove Temple haram 1"');
    expect(html).toContain('TAG-8841 · 11.2500 g pure gold');
    expect(html).toContain('https://files.test/FILE-2026-00001.jpg');
    expectNoPrice(html);
    expect(attachedLine(3)).toBe('3 attached');
  });
  it('the picker row shows a photo thumbnail, the tag, the purity and the pure gold, and no price', async () => {
    const html = renderAs('Rajesh Verma', 'staff', <PickerRow piece={shareable(1)} photoUrl="https://files.test/a.jpg" attached={false} onToggle={() => {}} />);
    expect(html).toContain('https://files.test/a.jpg');
    expect(html).toContain('TAG-8841');
    expect(html).toContain('22K');
    expect(html).toContain('11.2500 g');
    expectNoPrice(html);
  });
  it('the picker lists pieces from the server with Load more and the photo from readFileLinks', async () => {
    const items = [shareable(1), shareable(2)];
    const def = defineQuery({ op: 'listShareablePieces', input: pickerInput('') });
    const seeded = await cacheWith([
      [def, page(items, 'next')],
      [photoLinksQuery(items.map((i) => i.photoFileId as string), 'thumbnail'), links(items.map((i) => i.photoFileId as string))],
    ]);
    const html = renderAs('Rajesh Verma', 'staff', <PiecePicker open attachedIds={['TAG-8841']} onClose={() => {}} onToggle={() => {}} />, { queries: seeded.queries });
    expect(html).toContain('Temple haram 2');
    expect(html).toContain('Load more');
    expect(html).toContain('Search name, tag or style');
    expect(html).toContain('https://files.test/FILE-2026-00002.jpg');
    expect(html).toContain('Done · 1 attached');
    expectNoPrice(html);
  });
});

describe('preview (EP-34-S6)', () => {
  it('AC1, AC2: the phone shows the server text; See the pieces only when pieces are attached', async () => {
    const withPieces = await cacheWith([
      [draftQuery(BC), ok(draft({ pieces: [piece(1)] }))],
      [previewQuery(BC), ok(preview({ hasPieces: true }))],
      [audienceQuery, audienceAnswer()],
      [templatesQuery, ok({ ok: true, items: templates })],
      [photoLinksQuery(['FILE-2026-00001'], 'thumbnail'), links(['FILE-2026-00001'])],
    ]);
    const html = renderAs('Rajesh Verma', 'staff', <BroadcastScreen initialDraftId={BC} />, { queries: withPieces.queries });
    expect(html).toContain('Namaste Meera, our Deepavali bridal collection is now in the showroom.');
    expect(html).toContain('See the pieces');
    const without = await cacheWith([
      [draftQuery(BC), ok(draft())],
      [previewQuery(BC), ok(preview())],
      [audienceQuery, audienceAnswer()],
      [templatesQuery, ok({ ok: true, items: templates })],
    ]);
    expect(renderAs('Rajesh Verma', 'staff', <BroadcastScreen initialDraftId={BC} />, { queries: without.queries })).not.toContain('See the pieces');
  });
  it('AC4: a preview of a message waiting for approval says so', async () => {
    const { queries } = await cacheWith([
      [draftQuery(BC), ok(draft())],
      [previewQuery(BC), ok(preview({ waitingForApproval: true }))],
      [audienceQuery, audienceAnswer()],
      [templatesQuery, ok({ ok: true, items: templates })],
    ]);
    expect(renderAs('Rajesh Verma', 'staff', <BroadcastScreen initialDraftId={BC} />, { queries })).toContain('Waiting for WhatsApp approval');
  });
  it('AC5: nobody opted in says so and Send is off', async () => {
    const { queries } = await cacheWith([
      [draftQuery(BC), ok(draft({ audience: 'Wholesale' }))],
      [previewQuery(BC), ok(preview({ reachable: 0, nobodyWillReceive: true, firstName: 'Customer', text: 'Namaste Customer, hello.' }))],
      [audienceQuery, audienceAnswer()],
      [templatesQuery, ok({ ok: true, items: templates })],
    ]);
    const html = renderAs('Rajesh Verma', 'staff', <BroadcastScreen initialDraftId={BC} />, { queries });
    expect(html).toContain('Nobody opted-in is in that audience.');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Send</);
  });
});

describe('send (EP-34-S7)', () => {
  it('AC1: the card reads "Going to 86 opted-in VIP Bridal customers" and Send is on', async () => {
    const { queries } = await cacheWith([
      [draftQuery(BC), ok(draft())],
      [previewQuery(BC), ok(preview())],
      [audienceQuery, audienceAnswer()],
      [templatesQuery, ok({ ok: true, items: templates })],
    ]);
    const html = renderAs('Rajesh Verma', 'staff', <BroadcastScreen initialDraftId={BC} />, { queries });
    expect(html).toContain('Going to 86 opted-in VIP Bridal customers');
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Send</);
    expect(goingToLine('All', 310)).toBe('Going to 310 opted-in customers');
    expect(goingToLine('Regular', 1)).toBe('Going to 1 opted-in Regular customer');
  });
  it('with no audience chosen Send is off and says why', async () => {
    const { queries } = await cacheWith([
      [draftQuery(BC), ok(draft({ audience: null }))],
      [previewQuery(BC), ok(preview({ reachable: 0 }))],
      [audienceQuery, audienceAnswer()],
      [templatesQuery, ok({ ok: true, items: templates })],
    ]);
    const html = renderAs('Rajesh Verma', 'staff', <BroadcastScreen initialDraftId={BC} />, { queries });
    expect(html).toContain('Pick who this goes to.');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Send</);
  });
  it('a refusal comes back as the server sentence and a send refetches the draft, the status and the counts with the draft version', async () => {
    const { queries, fake } = await cacheWith([
      [draftQuery(BC), ok(draft())],
      [audienceQuery, audienceAnswer()],
    ]);
    fake.on('sendBroadcast', () => fail('domain', 'WhatsApp quiet hours run from 21:00 to 09:00, so no broadcast was sent.'));
    const controller = createActionController({ def: sendBroadcastAction, api: fake.api, queries, newKey: () => 'k1' });
    const refused = await controller.run({ broadcastId: BC, version: 3 });
    expect(refused).toMatchObject({ ok: false, message: 'WhatsApp quiet hours run from 21:00 to 09:00, so no broadcast was sent.' });
    expect(fake.callsOf('sendBroadcast')[0].input).toEqual({ broadcastId: BC, version: 3 });
    fake.on('readBroadcastStatus', () => ok(status()));
    fake.on('readBroadcastPreview', () => ok(preview()));
    fake.on('sendBroadcast', () => ok({ ok: true, id: BC }));
    queries.subscribe(statusQuery(BC), () => {});
    queries.subscribe(previewQuery(BC), () => {});
    await flush();
    const before = { draft: fake.callsOf('readBroadcastDraft').length, status: fake.callsOf('readBroadcastStatus').length, counts: fake.callsOf('countAudience').length };
    const sent = await controller.run({ broadcastId: BC, version: 3 });
    expect(sent.ok).toBe(true);
    expect(fake.callsOf('readBroadcastDraft').length).toBe(before.draft + 1);
    expect(fake.callsOf('readBroadcastStatus').length).toBe(before.status + 1);
    expect(fake.callsOf('countAudience').length).toBe(before.counts + 1);
  });
  it('a stale version is refused with the server sentence and the draft is read again', async () => {
    const fake = fakeApi();
    const clock = fakeTimers();
    const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
    fake.on('readBroadcastDraft', () => ok(draft()));
    queries.subscribe(draftQuery(BC), () => {});
    await flush();
    fake.on('updateBroadcastDraft', () => fail('conflict', 'Someone changed this broadcast. Reload it and try again.'));
    const controller = createActionController({ def: updateDraftAction, api: fake.api, queries, newKey: () => 'k2' });
    const before = fake.callsOf('readBroadcastDraft').length;
    const answer = await controller.run({ broadcastId: BC, version: 2, audience: 'Regular' });
    expect(answer).toMatchObject({ ok: false, code: 'conflict', message: 'Someone changed this broadcast. Reload it and try again.' });
    await clock.advance(300);
    expect(fake.callsOf('readBroadcastDraft').length).toBe(before + 1);
  });
});

describe('a sold piece drops off the draft (EP-34-S8)', () => {
  it('AC1: a refetch that no longer holds a piece names it on the removal line', async () => {
    const def = draftQuery(BC);
    const { queries, fake } = await cacheWith([[def, ok(draft({ pieces: [piece(1), piece(2)] }))]]);
    const heldBefore = (queries.getSnapshot(def).data as BroadcastDraft).pieces.map((p) => p.id);
    fake.on('readBroadcastDraft', () => ok(draft({ pieces: [piece(2)], version: 4 })));
    await queries.refetch(def);
    const heldAfter = (queries.getSnapshot(def).data as BroadcastDraft).pieces.map((p) => p.id);
    const gone = droppedTags(heldBefore, heldAfter);
    expect(gone).toEqual(['TAG-8841']);
    expect(removalLine(gone[0])).toBe('TAG-8841 was sold just now and was taken off this broadcast.');
    expect(droppedTags(['TAG-8841'], ['TAG-8841'])).toEqual([]);
  });
});

describe('schedule for later (EP-34-S10)', () => {
  it('the scheduled state shows the time in shop time and a Cancel button', async () => {
    const { queries } = await cacheWith([
      [previewQuery(BC), ok(preview())],
      [audienceQuery, audienceAnswer()],
    ]);
    const html = renderAs(
      'Rajesh Verma',
      'staff',
      <SendCard draftId={BC} draft={draft({ status: 'scheduled' })} scheduledFor="2026-11-22T04:30:00.000Z" onScheduled={() => {}} onNew={() => {}} />,
      { queries },
    );
    expect(html).toContain('Scheduled for 22 Nov 2026, 10:00 IST');
    expect(html).toContain('Cancel the schedule');
  });
  it('after the person left and came back, the screen opens on the scheduled broadcast with its time and Cancel', async () => {
    const { queries } = await cacheWith([
      [latestBroadcastQuery(true), ok({ ok: true, id: BC })],
      [draftQuery(BC), ok(draft({ status: 'scheduled', scheduledFor: '2026-11-22T04:30:00.000Z' }))],
      [previewQuery(BC), ok(preview())],
      [audienceQuery, audienceAnswer()],
    ]);
    const html = renderAs('Rajesh Verma', 'staff', <BroadcastScreen />, { queries });
    expect(html).toContain('Scheduled for 22 Nov 2026, 10:00 IST');
    expect(html).toContain('Cancel the schedule');
  });
  it('after the person left and came back, a sent broadcast shows its status panel with the counts', async () => {
    const { queries } = await cacheWith([
      [latestBroadcastQuery(true), ok({ ok: true, id: BC })],
      [draftQuery(BC), ok(draft({ status: 'sent' }))],
      [previewQuery(BC), ok(preview())],
      [audienceQuery, audienceAnswer()],
      [statusQuery(BC), ok(status({ delivered: 84, opened: 61, replied: 16 }))],
    ]);
    const html = renderAs('Rajesh Verma', 'staff', <BroadcastScreen />, { queries });
    expect(html).toContain('Sent.');
    expect(html).toContain('84 delivered · 61 opened');
    expect(html).toContain('16 replied');
  });
  it('with no broadcast sent or scheduled yet, the screen opens empty', async () => {
    const { queries } = await cacheWith([[latestBroadcastQuery(true), ok({ ok: true, id: null })]]);
    const html = renderAs('Rajesh Verma', 'staff', <BroadcastScreen />, { queries });
    expect(html).not.toContain('Scheduled for');
    expect(html).not.toContain('Sent.');
  });
  it('a draft offers Later next to Send', async () => {
    const { queries } = await cacheWith([
      [previewQuery(BC), ok(preview())],
      [audienceQuery, audienceAnswer()],
    ]);
    const html = renderAs('Rajesh Verma', 'staff', <SendCard draftId={BC} draft={draft()} scheduledFor={null} onScheduled={() => {}} onNew={() => {}} />, { queries });
    expect(html).toContain('>Later<');
    expect(html).toContain('>Send<');
  });
  it('Later sends the shop-local time to scheduleBroadcast; Cancel calls cancelScheduledBroadcast; both refetch the draft', async () => {
    const { queries, fake } = await cacheWith([[draftQuery(BC), ok(draft())]]);
    fake.on('scheduleBroadcast', () => ok({ ok: true, version: 4, scheduledFor: '2026-11-22T04:30:00.000Z' }));
    fake.on('cancelScheduledBroadcast', () => ok({ ok: true, version: 5 }));
    const schedule = createActionController({ def: scheduleBroadcastAction, api: fake.api, queries, newKey: () => 'k3' });
    const before = fake.callsOf('readBroadcastDraft').length;
    const answer = await schedule.run({ broadcastId: BC, version: 3, sendAt: '2026-11-22T10:00' });
    expect(answer.ok && answer.data.scheduledFor).toBe('2026-11-22T04:30:00.000Z');
    expect(fake.callsOf('scheduleBroadcast')[0].input).toEqual({ broadcastId: BC, version: 3, sendAt: '2026-11-22T10:00' });
    expect(fake.callsOf('readBroadcastDraft').length).toBe(before + 1);
    const cancel = createActionController({ def: cancelScheduleAction, api: fake.api, queries, newKey: () => 'k4' });
    expect((await cancel.run({ broadcastId: BC })).ok).toBe(true);
    expect(fake.callsOf('cancelScheduledBroadcast')).toHaveLength(1);
    expect(fake.callsOf('readBroadcastDraft').length).toBe(before + 2);
  });
  it('a time in the past shows the server sentence', async () => {
    const { queries, fake } = await cacheWith([[draftQuery(BC), ok(draft())]]);
    fake.on('scheduleBroadcast', () => fail('domain', 'Pick a time in the future.'));
    const schedule = createActionController({ def: scheduleBroadcastAction, api: fake.api, queries, newKey: () => 'k5' });
    expect(await schedule.run({ broadcastId: BC, version: 3, sendAt: '2020-01-01T10:00' })).toMatchObject({ ok: false, message: 'Pick a time in the future.' });
  });
});

describe('delivered, opened and replied (EP-34-S11, S9)', () => {
  it('AC1: the counts, the failures with their reasons and the replies with Open the lead and See all replies', async () => {
    const answer = status({
      failed: 2,
      failedReasons: [{ reason: 'Number is not on WhatsApp', count: 2 }],
      replies: [{ customerId: 'CU-001', customerName: 'Meera Nair', leadId: 'LD-2026-301', repliedAt: '2026-11-21T05:00:00.000Z' }],
    });
    const { queries } = await cacheWith([[statusQuery(BC), ok(answer)]]);
    const html = renderAs('Rajesh Verma', 'staff', <StatusPanel broadcastId={BC} />, { queries });
    for (const text of ['84 delivered · 61 opened', '16 replied', '2 failed', '2 · Number is not on WhatsApp', 'Meera Nair', 'Open the lead', 'See all replies']) {
      expect(html).toContain(text);
    }
    expectNoPrice(html);
    expect(deliveredLine(84, 61)).toBe('84 delivered · 61 opened');
    expect(repliedLine(16)).toBe('16 replied');
  });
  it('with no failures and no replies there is no failed line and no See all replies', async () => {
    const { queries } = await cacheWith([[statusQuery(BC), ok(status())]]);
    const html = renderAs('Rajesh Verma', 'staff', <StatusPanel broadcastId={BC} />, { queries });
    expect(html).not.toContain('failed');
    expect(html).not.toContain('See all replies');
  });
  it('a sent broadcast shows the status panel and no control to simulate a reply', async () => {
    const { queries } = await cacheWith([
      [draftQuery(BC), ok(draft({ status: 'sent' }))],
      [previewQuery(BC), ok(preview())],
      [statusQuery(BC), ok(status())],
      [audienceQuery, audienceAnswer()],
      [templatesQuery, ok({ ok: true, items: templates })],
    ]);
    const html = renderAs('Rajesh Verma', 'staff', <BroadcastScreen initialDraftId={BC} />, { queries });
    expect(html).toContain('84 delivered · 61 opened');
    expect(html).toContain('Start another broadcast');
    expect(html).not.toContain('Simulate');
  });
});

describe('push aged pieces from the ageing alert (EP-34-S15)', () => {
  it('AC1, AC5: the draft holds the aged pieces, no audience is chosen and Send is off until one is', async () => {
    const six = [1, 2, 3, 4, 5, 6].map((n) => piece(n));
    const { queries } = await cacheWith([
      [draftQuery(BC), ok(draft({ audience: null, template: null, text: '', pieces: six }))],
      [previewQuery(BC), ok(preview({ reachable: 0, text: '' }))],
      [audienceQuery, audienceAnswer()],
      [templatesQuery, ok({ ok: true, items: templates })],
      [photoLinksQuery(six.map((p) => p.photoFileId as string), 'thumbnail'), links(six.map((p) => p.photoFileId as string))],
    ]);
    const html = renderAs('Sanjay Seth', 'owner', <BroadcastScreen initialDraftId={BC} fromAgeingAlert />, { queries });
    expect(html).toContain('6 attached');
    expect(html).not.toContain('aria-checked="true"');
    expect(html).toContain('Pick who this goes to.');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Send</);
  });
  it('AC2: the action asks the server with no input and a left-out tag is named', async () => {
    const fake = fakeApi();
    fake.on('createBroadcastFromAgeingAlert', () => ok({ ok: true, id: BC, leftOutTags: ['TAG-9001', 'TAG-9002'] }));
    const controller = createActionController({ def: ageingDraftAction, api: fake.api, queries: null, newKey: () => 'k6' });
    const answer = await controller.run({});
    expect(fake.callsOf('createBroadcastFromAgeingAlert')).toHaveLength(1);
    expect(fake.callsOf('createBroadcastFromAgeingAlert')[0].input).toEqual({});
    expect(answer.ok && answer.data.leftOutTags).toEqual(['TAG-9001', 'TAG-9002']);
    expect(leftOutLine(['TAG-9001', 'TAG-9002'])).toBe('TAG-9001, TAG-9002 were left out: a broadcast carries at most 50 pieces.');
    expect(leftOutLine(['TAG-9001'])).toBe('TAG-9001 was left out: a broadcast carries at most 50 pieces.');
    expect(leftOutLine([])).toBeNull();
  });
  it('a staff member the server refuses gets the server sentence', async () => {
    const fake = fakeApi();
    fake.on('createBroadcastFromAgeingAlert', () => fail('forbidden', 'Only the owner can start a broadcast from the ageing alert.'));
    const controller = createActionController({ def: ageingDraftAction, api: fake.api, queries: null, newKey: () => 'k7' });
    expect(await controller.run({})).toMatchObject({ ok: false, message: 'Only the owner can start a broadcast from the ageing alert.' });
  });
  it('only the presence of the alert\'s pieceIds param starts the draft', () => {
    expect(arrivedFromAgeingAlert({ pieceIds: 'TAG-1,TAG-2' })).toBe(true);
    expect(arrivedFromAgeingAlert({ pieceIds: '' })).toBe(true);
    expect(arrivedFromAgeingAlert(undefined)).toBe(false);
    expect(arrivedFromAgeingAlert({ leadId: 'LD-1' })).toBe(false);
  });
});
