import { describe, expect, it } from 'vitest';
import { createActionController } from '../../query/action-controller';
import { createQueryClient } from '../../query/query-client';
import { fakeApi, fakeTimers, flush, networkFail, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { WishPreviewCard, Wishes } from './Wishes';
import {
  type QueueItem,
  type SentWish,
  type WishSetup,
  previewQuery,
  queueQuery,
  sendOutcomeLine,
  sendWishesAction,
  sentQuery,
  sentStatusLine,
  setupQuery,
} from './wishes-queries';
const row = (over: Partial<QueueItem> = {}): QueueItem => ({
  customerId: 'CU-001',
  name: 'Meera Nair',
  occasion: 'birthday',
  when: 'today',
  group: 'VIP Bridal',
  groupLine: 'VIP Bridal · last took home Gold chain',
  pieceCount: 1,
  lastPieceName: 'Gold chain',
  optedIn: true,
  consentLine: 'opted in · will auto-send at 9 am unless you send now',
  action: 'send_now',
  phone: null,
  wish: null,
  ...over,
});
const anita = row({
  customerId: 'CU-002',
  name: 'Anita Rao',
  occasion: 'anniversary',
  group: 'Regular',
  groupLine: 'Regular · 3 pieces with us',
  pieceCount: 3,
  lastPieceName: 'Bangle',
  optedIn: false,
  consentLine: 'not opted in to WhatsApp · will not auto-send',
  action: 'call_instead',
  phone: '+919884021107',
});
const ravi = row({
  customerId: 'CU-003',
  name: 'Ravi Kumar',
  when: 'tomorrow',
  group: 'Regular',
  groupLine: 'Regular',
  pieceCount: 0,
  lastPieceName: null,
  consentLine: 'opted in · scheduled for 9 am tomorrow',
  action: 'preview',
});
const queue = (items: QueueItem[]) => ok({ ok: true, today: '2026-10-02', tomorrow: '2026-10-03', autoSend: true, count: items.length, items });
const setup = (over: Partial<WishSetup> = {}): WishSetup => ({
  ok: true,
  senders: {
    version: 3,
    identities: [
      { name: 'Shop main', wishSlot: 1, wishDisplayName: 'Sanjay (Owner)', active: true, isDefault: true },
      { name: 'Showroom', wishSlot: 2, wishDisplayName: 'Priya (Showroom)', active: false, isDefault: false },
      { name: 'Spare', wishSlot: null, wishDisplayName: null, active: true, isDefault: false },
    ],
  },
  templates: [
    {
      occasion: 'birthday',
      text: 'Happy birthday {name}! Warm wishes.',
      version: 2,
      approval: 'pending',
      rejectionReason: null,
      sendingVersion: 1,
      sendingText: 'Happy birthday {name}!',
      editedBy: 'Sanjay Seth',
      editedAt: '2026-10-01T05:00:00.000Z',
    },
    {
      occasion: 'anniversary',
      text: 'Happy anniversary {name}!',
      version: 1,
      approval: 'rejected',
      rejectionReason: 'Looks like promotion',
      sendingVersion: null,
      sendingText: null,
      editedBy: null,
      editedAt: '2026-10-01T05:00:00.000Z',
    },
  ],
  ...over,
});
const sentItem = (over: Partial<SentWish> = {}): SentWish => ({
  id: 'WS-2026-00001',
  customerId: 'CU-004',
  customerName: 'Kavya Iyer',
  occasion: 'birthday',
  senderName: 'Sanjay (Owner)',
  sentBy: 'System',
  status: 'delivered',
  queuedAt: '2026-10-02T03:30:00.000Z',
  sentAt: '2026-10-02T03:30:00.000Z',
  sentAtLocal: '2026-10-02T09:00:00.000+05:30',
  failureReason: null,
  templateVersion: 1,
  ...over,
});
const sent = (items: SentWish[]) => ok({ ok: true, date: '2026-10-02', todayCount: items.length, items });
/** A cache whose reads of the screen have been answered before it renders. */
async function screenCache(answers: { queue?: ReturnType<typeof ok>; setup?: ReturnType<typeof ok>; sent?: ReturnType<typeof ok> }) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  if (answers.queue) {
    fake.on('listWishesQueue', () => answers.queue as ReturnType<typeof ok>);
    queries.subscribe(queueQuery, () => {});
  }
  if (answers.setup) {
    fake.on('readWishSetup', () => answers.setup as ReturnType<typeof ok>);
    queries.subscribe(setupQuery, () => {});
  }
  if (answers.sent) {
    fake.on('listSentWishes', () => answers.sent as ReturnType<typeof ok>);
    queries.subscribe(sentQuery, () => {});
  }
  await flush();
  return { fake, queries };
}
describe('wishes queue (EP-33-S3)', () => {
  it('EP-33-S3 AC1-AC4: rows show the name, occasion and day, the group line and the consent line from the server', async () => {
    const { queries } = await screenCache({ queue: queue([row(), anita, ravi]) });
    const html = renderAs('Rajesh Verma', 'staff', <Wishes />, { queries });
    for (const text of [
      'Coming up · 3',
      'MN',
      'Meera Nair · birthday today',
      'VIP Bridal · last took home Gold chain',
      'opted in · will auto-send at 9 am unless you send now',
      'Anita Rao · anniversary today',
      'Regular · 3 pieces with us',
      'not opted in to WhatsApp · will not auto-send',
      'Ravi Kumar · birthday tomorrow',
      'opted in · scheduled for 9 am tomorrow',
      'Send now',
      'Send selected (0)',
    ]) {
      expect(html).toContain(text);
    }
    expect(html.match(/>Preview</g)).toHaveLength(3);
    expect(html.match(/>Send now</g)).toHaveLength(1);
    expect(html).not.toContain('₹');
  });
  it('EP-33-S3 AC5: loading says so, and a failed read offers Try again', async () => {
    expect(renderAs('Rajesh Verma', 'staff', <Wishes />)).toContain('Loading the wishes queue…');
    const { queries } = await screenCache({ queue: networkFail() });
    const html = renderAs('Rajesh Verma', 'staff', <Wishes />, { queries });
    expect(html).toContain('The wishes queue could not be loaded.');
    expect(html).toContain('Try again');
  });
});
describe('not opted in (EP-33-S6)', () => {
  it('EP-33-S6 AC1, AC3, AC4: a not-opted-in row offers a tel: Call instead link and cannot be selected or sent', async () => {
    const { queries } = await screenCache({ queue: queue([anita]) });
    const html = renderAs('Rajesh Verma', 'staff', <Wishes />, { queries });
    expect(html).toContain('href="tel:+919884021107"');
    expect(html).toContain('Call instead · +919884021107');
    expect(html).not.toContain('type="checkbox"');
    expect(html).not.toContain('>Send now<');
    expect(html).not.toContain('Send selected');
  });
  it('only send_now rows carry a checkbox', async () => {
    const { queries } = await screenCache({ queue: queue([row(), anita, ravi]) });
    const html = renderAs('Rajesh Verma', 'staff', <Wishes />, { queries });
    expect(html.match(/type="checkbox"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Select Meera Nair"');
  });
});
describe('send now and send selected (EP-33-S4)', () => {
  it('EP-33-S4: sendWishes refetches the queue and the sent list, and a skipped item reads as its sentence', async () => {
    const { fake, queries } = await screenCache({ queue: queue([row()]), sent: sent([]) });
    const results = [
      { customerId: 'CU-001', occasion: 'birthday', outcome: 'queued', message: null, wishId: 'WS-2026-00002' },
      { customerId: 'CU-002', occasion: 'anniversary', outcome: 'skipped_not_opted_in', message: 'Anita Rao is not opted in to WhatsApp, so no wish was sent.', wishId: null },
    ] as const;
    fake.on('sendWishes', () => ok({ ok: true, results }));
    const controller = createActionController({ def: sendWishesAction, api: fake.api, queries, newKey: () => 'key-1' });
    const answer = await controller.run({ items: [{ customerId: 'CU-001', occasion: 'birthday' }, { customerId: 'CU-002', occasion: 'anniversary' }], senderSlot: 1 });
    expect(answer.ok).toBe(true);
    await flush();
    expect(fake.callsOf('listWishesQueue')).toHaveLength(2);
    expect(fake.callsOf('listSentWishes')).toHaveLength(2);
    expect(sendOutcomeLine(results[0], 'Meera Nair')).toBe('Meera Nair: queued to send.');
    expect(sendOutcomeLine(results[1], 'Anita Rao')).toBe('Anita Rao: Anita Rao is not opted in to WhatsApp, so no wish was sent.');
    expect(sendOutcomeLine({ ...results[0], outcome: 'already_wished', message: 'already wished this year', wishId: null }, 'Meera Nair')).toBe(
      'Meera Nair: already wished this year',
    );
  });
});
describe('wish senders (EP-33-S7)', () => {
  it('EP-33-S7 AC5: Sent from lists only the switched-on wish slots by their wish name; the owner form is hidden for staff', async () => {
    const { queries } = await screenCache({ setup: ok(setup()) });
    const staff = renderAs('Rajesh Verma', 'staff', <Wishes />, { queries });
    expect(staff).toContain('Sanjay (Owner)');
    expect(staff).not.toContain('Priya (Showroom)');
    expect(staff.match(/role="radio"/g)).toHaveLength(1);
    expect(staff).toContain('aria-checked="true"');
    expect(staff).not.toContain('Save the senders');
    const owner = renderAs('Sanjay Seth', 'owner', <Wishes />, { queries });
    expect(owner).toContain('Save the senders');
    expect(owner).toContain('Sender 2');
  });
});
describe('the messages (EP-33-S8)', () => {
  it('EP-33-S8 AC3: a pending version says it is waiting for WhatsApp approval; a rejection shows its reason', async () => {
    const { queries } = await screenCache({ setup: ok(setup()) });
    const html = renderAs('Rajesh Verma', 'staff', <Wishes />, { queries });
    expect(html).toContain('Happy birthday {name}! Warm wishes.');
    expect(html).toContain('Waiting for WhatsApp approval');
    expect(html).toContain('Until then wishes send the approved message: Happy birthday {name}!');
    expect(html).toContain('Rejected by WhatsApp: Looks like promotion');
    expect(html).not.toContain('Edit the message');
  });
  it('only the owner is offered the message editor', async () => {
    const { queries } = await screenCache({ setup: ok(setup()) });
    const html = renderAs('Sanjay Seth', 'owner', <Wishes />, { queries });
    expect(html.match(/Edit the message/g)).toHaveLength(2);
    expect(html).toContain('Save the birthday message');
  });
});
describe('preview (EP-33-S11)', () => {
  it('EP-33-S11 AC1: the preview shows the server text and names the sender', async () => {
    const fake = fakeApi();
    const clock = fakeTimers();
    const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
    fake.on('readWishPreview', () =>
      ok({ ok: true, text: 'Happy birthday Meera! Warm wishes.', firstName: 'Meera', senderName: 'Sanjay (Owner)', templateVersion: 1, waitingForApproval: false }),
    );
    queries.subscribe(previewQuery({ customerId: 'CU-001', occasion: 'birthday', senderSlot: 1 }), () => {});
    await flush();
    const html = renderAs('Rajesh Verma', 'staff', <WishPreviewCard customerId="CU-001" occasion="birthday" senderSlot={1} />, { queries });
    expect(html).toContain('Happy birthday Meera! Warm wishes.');
    expect(html).toContain('From Sanjay (Owner)');
    expect(html).not.toContain('Waiting for WhatsApp approval');
  });
});
describe('sent today (EP-33-S12)', () => {
  it('EP-33-S12 AC1, AC2: sent and delivered wishes show the time; a failed one its reason', async () => {
    const { queries } = await screenCache({
      sent: sent([sentItem(), sentItem({ id: 'WS-2026-00002', customerName: 'Ravi Kumar', status: 'failed', sentAt: null, sentAtLocal: null, failureReason: 'Number is not on WhatsApp' })]),
    });
    const html = renderAs('Rajesh Verma', 'staff', <Wishes />, { queries });
    expect(html).toContain('Sent today · 2');
    expect(html).toContain('Kavya Iyer · birthday');
    expect(html).toContain('sent 09:00 · delivered');
    expect(html).toContain('failed · Number is not on WhatsApp');
    expect(sentStatusLine({ status: 'sent', sentAtLocal: '2026-10-02T09:05:00.000+05:30', failureReason: null })).toBe('sent 09:05');
  });
});
