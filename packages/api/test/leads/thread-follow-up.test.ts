/**
 * Thread follow-up (Gmail lead automation, design 2.10; FR8): findLeadByThread and addThreadFollowUp
 * against the real database, with the lead made by the real intake.
 */
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { type InboundMessageInput, intakeInboundMessage } from '../../src/leads/intake.js';
import { addThreadFollowUp, FOLLOW_UP_MAX_CHARS, findLeadByThread, LEAD_MESSAGE_MAX_CHARS } from '../../src/leads/thread-follow-up.js';
import { describeDb, testPool } from '../db/db-test-helpers.js';
import { inTx, notificationsOf, notifyConsumer, notifyShop } from '../notifications/notify-test-helpers.js';
import { auditsOf, intakeRowsOf, leadAlertsOf, leadsOf } from './intake-test-helpers.js';
const NOW = new Date('2026-12-01T10:05:00.000Z');
const THREAD = 'gmail:thread-1';
function input(over: Partial<InboundMessageInput> = {}): InboundMessageInput {
  return {
    channel: 'email',
    providerMessageId: 'gmail:m1',
    emailMessageId: 'rfc-1@mail.example.test',
    threadId: THREAD,
    senderPhone: null,
    senderAddress: 'ramesh.customer@example.test',
    senderName: 'Ramesh Kumar',
    subject: 'Bangles order',
    receivedAt: new Date('2026-12-01T10:00:00.000Z'),
    text: 'I want to order 2 bangles.',
    fileCodes: [],
    notKeptNotes: [],
    repliedToOutboundCode: null,
    ...over,
  };
}
describeDb('thread follow-up', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(4);
  });
  afterAll(async () => {
    await pool.end();
  });
  async function shopWithLead(name: string) {
    const shop = await notifyShop(pool, name);
    const { leadCode } = await inTx(pool, (tx) => intakeInboundMessage(tx, shop.ctx, NOW, input()));
    const lead = await inTx(pool, (tx) => findLeadByThread(tx, shop.ctx, 'email', THREAD));
    if (lead === null) throw new Error('no lead');
    expect(lead.leadCode).toBe(leadCode);
    return { shop, lead };
  }
  it('findLeadByThread answers the lead of the thread, and null for another thread, channel or shop', async () => {
    const { shop, lead } = await shopWithLead('Follow-up find');
    expect(lead).toMatchObject({ leadCode: 'LD-2026-001' });
    expect(await inTx(pool, (tx) => findLeadByThread(tx, shop.ctx, 'email', 'gmail:other'))).toBeNull();
    expect(await inTx(pool, (tx) => findLeadByThread(tx, shop.ctx, 'whatsapp', THREAD))).toBeNull();
    const other = await notifyShop(pool, 'Follow-up find other');
    expect(await inTx(pool, (tx) => findLeadByThread(tx, other.ctx, 'email', THREAD))).toBeNull();
  });
  it('appends the text under a dated heading (shop time), links a row to the lead, audits once and emits a non-arrival alert', async () => {
    const { shop, lead } = await shopWithLead('Follow-up add');
    const before = (await leadsOf(pool, shop))[0];
    const result = await inTx(pool, (tx) =>
      addThreadFollowUp(tx, shop.ctx, NOW, {
        lead,
        input: input({ providerMessageId: 'gmail:m2', emailMessageId: 'rfc-2@mail.example.test', receivedAt: new Date('2026-12-14T05:12:00.000Z'), text: 'Yes, please send photos.' }),
      }),
    );
    expect(result).toEqual({ duplicate: false });
    const [after, ...more] = await leadsOf(pool, shop);
    expect(more).toEqual([]);
    expect(after.message).toBe('I want to order 2 bangles.\n\n--- Follow-up 14 Dec 2026, 10:42 ---\nYes, please send photos.');
    expect(after).toMatchObject({ state: before.state, arrived_at: before.arrived_at, version: before.version + 1 });
    expect((await intakeRowsOf(pool, shop)).map((r) => [r.provider_message_id, r.lead_code, r.duplicate_of, r.raw_text])).toEqual([
      ['gmail:m1', lead.leadCode, null, 'I want to order 2 bangles.'],
      ['gmail:m2', lead.leadCode, null, 'Yes, please send photos.'],
    ]);
    const audits = await auditsOf(pool, shop, ['lead_follow_up_added']);
    expect(audits).toEqual([
      expect.objectContaining({ actor_id: null, actor_name: 'System (email intake)', entity_type: 'lead', entity_id: lead.leadCode, after_value: { inboundMessageId: expect.any(String) } }),
    ]);
    const alerts = await leadAlertsOf(pool, shop);
    expect(alerts).toHaveLength(2);
    expect(alerts[1].payload).not.toHaveProperty('phase');
    expect(alerts[1]).toMatchObject({ entity_id: lead.leadCode, entity_version: after.version });
    await notifyConsumer(pool, { now: () => NOW }, shop).drain();
    expect(await notificationsOf(pool, shop, 'lead_new')).toHaveLength(2);
  });
  it('a message already stored changes nothing', async () => {
    const { shop, lead } = await shopWithLead('Follow-up repeat');
    const follow = input({ providerMessageId: 'gmail:m2', text: 'Second' });
    await inTx(pool, (tx) => addThreadFollowUp(tx, shop.ctx, NOW, { lead, input: follow }));
    const snapshot = async () => [(await leadsOf(pool, shop))[0], await intakeRowsOf(pool, shop), await auditsOf(pool, shop, ['lead_follow_up_added']), await leadAlertsOf(pool, shop)];
    const first = await snapshot();
    expect(await inTx(pool, (tx) => addThreadFollowUp(tx, shop.ctx, NOW, { lead, input: follow }))).toEqual({ duplicate: true });
    expect(await snapshot()).toEqual(first);
  });
  it('with no text the row and the audit entry are written and the lead message is unchanged', async () => {
    const { shop, lead } = await shopWithLead('Follow-up empty');
    const before = (await leadsOf(pool, shop))[0];
    await inTx(pool, (tx) => addThreadFollowUp(tx, shop.ctx, NOW, { lead, input: input({ providerMessageId: 'gmail:m2', text: null }) }));
    expect((await leadsOf(pool, shop))[0].message).toBe(before.message);
    expect(await intakeRowsOf(pool, shop)).toHaveLength(2);
    expect(await auditsOf(pool, shop, ['lead_follow_up_added'])).toHaveLength(1);
  });
  it('appends at most 2,000 characters of a long text, ending in " ..."', async () => {
    const { shop, lead } = await shopWithLead('Follow-up long');
    await inTx(pool, (tx) => addThreadFollowUp(tx, shop.ctx, NOW, { lead, input: input({ providerMessageId: 'gmail:m2', text: 'x'.repeat(5_000) }) }));
    const message = (await leadsOf(pool, shop))[0].message ?? '';
    const appended = message.slice(message.indexOf('\n', message.indexOf('--- Follow-up')) + 1);
    expect(appended).toHaveLength(FOLLOW_UP_MAX_CHARS);
    expect(appended.endsWith('x ...')).toBe(true);
    expect((await intakeRowsOf(pool, shop))[1].raw_text).toHaveLength(5_000);
  });
  it('stops appending once the lead message has 50,000 characters, and still records the message', async () => {
    const { shop, lead } = await shopWithLead('Follow-up cap');
    await pool.query(`update leads set message = $2 where shop_id = $1`, [shop.shopId, 'y'.repeat(LEAD_MESSAGE_MAX_CHARS)]);
    await inTx(pool, (tx) => addThreadFollowUp(tx, shop.ctx, NOW, { lead, input: input({ providerMessageId: 'gmail:m2', text: 'more' }) }));
    expect((await leadsOf(pool, shop))[0].message).toHaveLength(LEAD_MESSAGE_MAX_CHARS);
    expect(await intakeRowsOf(pool, shop)).toHaveLength(2);
    expect(await auditsOf(pool, shop, ['lead_follow_up_added'])).toHaveLength(1);
  });
  it('a lead in any state takes a follow-up and stays in that state', async () => {
    const { shop, lead } = await shopWithLead('Follow-up lost');
    await pool.query(`update leads set state = 'lost', lost_reason = 'Not needed' where shop_id = $1`, [shop.shopId]);
    await inTx(pool, (tx) => addThreadFollowUp(tx, shop.ctx, NOW, { lead, input: input({ providerMessageId: 'gmail:m2', text: 'Still interested' }) }));
    const [row] = await leadsOf(pool, shop);
    expect(row.state).toBe('lost');
    expect(row.message).toContain('Still interested');
  });
});
