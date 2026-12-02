/**
 * WhatsApp templates (EP-12-S2, S11 flags) through the production app with a FakeWhatsAppProvider:
 * createWhatsAppTemplate submits and stores pending (AC1), provider status updates through
 * applyTemplateStatus (AC2, AC3, audited as the WhatsApp intake), listWhatsAppTemplates for the
 * owner and forbidden for staff (AC4), the English-only and no-price refusal (AC5).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WhatsAppProviderError } from '../../src/whatsapp/provider.js';
import { applyTemplateStatus, NOT_CONNECTED_TEMPLATE, secretPositions } from '../../src/whatsapp/templates.js';
import { describeDb } from '../db/db-test-helpers.js';
import { startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';
import { FakeWhatsAppProvider } from './fake-provider.js';
const EDIT_TOKEN = { name: 'edit_token', purpose: 'edit_token', language: 'en', body: 'JGD: confirm edit to {{1}}. Token {{2}}' };
const WISH = { name: 'wish_birthday', purpose: 'wish', language: 'en', body: 'Happy birthday {{1}} from all of us at JGD.' };
describeDb('EP-12-S2 WhatsApp templates', () => {
  let h: UsersHarness;
  const fake = new FakeWhatsAppProvider();
  beforeAll(async () => {
    h = await startUsersHarness({ whatsapp: { provider: fake } });
  });
  afterAll(async () => {
    await h?.close();
  });
  const templateRow = async (name: string) =>
    (
      await h.pool.query<{
        status: string;
        provider_template_id: string | null;
        secret_variables: number[];
        rejection_reason: string | null;
        updated_at: Date;
        purpose: string;
      }>(
        `select status, provider_template_id, secret_variables, rejection_reason, updated_at, purpose
           from whatsapp_templates where shop_id = $1 and name = $2`,
        [h.shop.shopId, name],
      )
    ).rows[0];
  const auditOf = async (name: string) =>
    (
      await h.pool.query<{ kind: string; actor_name: string; actor_role: string; entity_type: string; before_value: unknown; after_value: unknown }>(
        `select kind, actor_name, actor_role, entity_type, before_value, after_value from audit_entries
          where shop_id = $1 and entity_id = $2 and entity_type = 'whatsapp_template' order by at, kind`,
        [h.shop.shopId, name],
      )
    ).rows;
  it('AC1: the owner registers edit_token; it is submitted as an authentication template and stored pending', async () => {
    const res = await h.asOwner('createWhatsAppTemplate', EDIT_TOKEN);
    expect(res).toEqual({ status: 200, body: { ok: true, id: 'edit_token' } });
    expect(fake.registered).toEqual([
      { name: 'edit_token', category: 'AUTHENTICATION', language: 'en', body: EDIT_TOKEN.body, examples: undefined },
    ]);
    const row = await templateRow('edit_token');
    expect(row).toMatchObject({ status: 'pending', provider_template_id: 'fake-tpl-1', purpose: 'edit_token' });
    // S11: the code is the last variable of an edit token, so it is secret.
    expect(row.secret_variables).toEqual([2]);
    expect(await auditOf('edit_token')).toEqual([
      {
        kind: 'whatsapp_template_registered',
        actor_name: 'Sanjay Seth',
        actor_role: 'owner',
        entity_type: 'whatsapp_template',
        before_value: null,
        after_value: { status: 'pending', purpose: 'edit_token' },
      },
    ]);
  });
  it('AC2: the provider approves edit_token; status approved, updated at from the server clock, a System entry', async () => {
    const at = new Date('2026-12-01T09:15:00.000Z');
    expect(await applyTemplateStatus(h.pool, h.shop, { providerTemplateId: 'fake-tpl-1', status: 'approved', at })).toBe(true);
    const row = await templateRow('edit_token');
    expect(row.status).toBe('approved');
    expect(row.updated_at.toISOString()).toBe(at.toISOString());
    const entries = await auditOf('edit_token');
    expect(entries.at(-1)).toEqual({
      kind: 'whatsapp_template_status_changed',
      actor_name: 'WhatsApp intake',
      actor_role: 'system',
      entity_type: 'whatsapp_template',
      before_value: { status: 'pending' },
      after_value: { status: 'approved' },
    });
    // The same status again changes nothing and writes nothing.
    expect(await applyTemplateStatus(h.pool, h.shop, { providerTemplateId: 'fake-tpl-1', status: 'approved', at })).toBe(false);
    expect(await auditOf('edit_token')).toHaveLength(entries.length);
  });
  it('AC3: the provider rejects wish_birthday; its reason is kept on the row', async () => {
    expect((await h.asOwner('createWhatsAppTemplate', WISH)).status).toBe(200);
    expect(fake.registered.at(-1)?.category).toBe('MARKETING');
    expect((await templateRow('wish_birthday')).secret_variables).toEqual([]);
    await applyTemplateStatus(h.pool, h.shop, {
      name: 'wish_birthday',
      status: 'rejected',
      reason: 'INVALID_FORMAT',
      at: new Date('2026-12-01T10:00:00.000Z'),
    });
    expect(await templateRow('wish_birthday')).toMatchObject({ status: 'rejected', rejection_reason: 'INVALID_FORMAT' });
  });
  it('AC4: the owner lists each template with name, purpose, language, status and updated at; staff get forbidden', async () => {
    const res = await h.asOwner('listWhatsAppTemplates', {});
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      ok: true,
      items: [
        {
          name: 'wish_birthday',
          purpose: 'wish',
          language: 'en',
          status: 'rejected',
          rejectionReason: 'INVALID_FORMAT',
          updatedAt: '2026-12-01T10:00:00.000Z',
        },
        { name: 'edit_token', purpose: 'edit_token', language: 'en', status: 'approved', rejectionReason: null, updatedAt: '2026-12-01T09:15:00.000Z' },
      ],
      nextCursor: null,
      pageSize: 50,
    });
    const page = await h.asOwner('listWhatsAppTemplates', { pageSize: 1 });
    expect((page.body.items as unknown[]).length).toBe(1);
    const next = await h.asOwner('listWhatsAppTemplates', { pageSize: 1, cursor: page.body.nextCursor });
    expect((next.body.items as Array<{ name: string }>).map((i) => i.name)).toEqual(['edit_token']);
    for (const op of ['listWhatsAppTemplates', 'createWhatsAppTemplate']) {
      const refused = await h.call(op, op === 'createWhatsAppTemplate' ? { ...WISH, name: 'staff_try' } : {}, { session: h.session });
      expect(refused).toEqual({ status: 403, body: { code: 'forbidden', message: 'Only the owner can register and list WhatsApp templates.' } });
    }
  });
  it('AC5: a template not in English, or with a price or rupee amount, is refused and nothing is submitted', async () => {
    const before = fake.registered.length;
    for (const input of [
      { ...WISH, name: 'wish_hindi', language: 'hi' },
      { ...WISH, name: 'offer_price', purpose: 'broadcast', body: 'Bridal sets from ₹ 1,50,000 this week, {{1}}.' },
      { ...WISH, name: 'offer_rs', purpose: 'broadcast', body: 'Gold coins at Rs. 6500 for {{1}}.' },
    ]) {
      const res = await h.asOwner('createWhatsAppTemplate', input);
      expect(res).toEqual({ status: 422, body: { code: 'rule_refused', message: 'WhatsApp templates in v1 are English only and carry no price.' } });
      expect(await templateRow(input.name)).toBeUndefined();
    }
    expect(fake.registered).toHaveLength(before);
  });
  it('refuses a name taken already, a bad name and a secret position past the last variable', async () => {
    expect(await h.asOwner('createWhatsAppTemplate', EDIT_TOKEN)).toEqual({
      status: 400,
      body: { code: 'validation', message: 'A WhatsApp template named edit_token already exists.', field: 'name' },
    });
    expect((await h.asOwner('createWhatsAppTemplate', { ...WISH, name: 'Wish Birthday' })).body).toMatchObject({
      code: 'validation',
      field: 'name',
    });
    expect(await h.asOwner('createWhatsAppTemplate', { ...WISH, name: 'wish_secret', secretVariables: [2] })).toEqual({
      status: 400,
      body: { code: 'validation', message: 'The body has no variable {{2}}.', field: 'secretVariables' },
    });
  });
  it('two owners registering one name at once: one is stored, the other is refused, and Meta gets it once', async () => {
    const before = fake.registered.length;
    const input = { ...WISH, name: 'wish_anniversary', body: 'Happy anniversary {{1}} from all of us at JGD.' };
    const answers = await Promise.all([h.asOwner('createWhatsAppTemplate', input), h.asOwner('createWhatsAppTemplate', input)]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 400]);
    expect(answers.find((a) => a.status === 400)?.body).toMatchObject({ code: 'validation', field: 'name' });
    expect(fake.registered.slice(before).map((r) => r.name)).toEqual(['wish_anniversary']);
  });
  it('a provider refusal answers rule_refused naming the template, with nothing stored', async () => {
    const failing = new FakeWhatsAppProvider();
    failing.registerTemplate = async () => {
      throw new WhatsAppProviderError('rejected', 'The WhatsApp provider refused the request (400)', 100);
    };
    const other = await startUsersHarness({ whatsapp: { provider: failing } });
    try {
      const res = await other.asOwner('createWhatsAppTemplate', WISH);
      expect(res.status).toBe(422);
      expect(res.body.message).toBe('The WhatsApp provider did not take the template wish_birthday: The WhatsApp provider refused the request (400)');
      const { rows } = await other.pool.query('select 1 from whatsapp_templates where shop_id = $1', [other.shop.shopId]);
      expect(rows).toEqual([]);
    } finally {
      await other.close();
    }
  });
});
describeDb('EP-12-S2 without WhatsApp connected', () => {
  let h: UsersHarness;
  beforeAll(async () => {
    h = await startUsersHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  it('registering a template is refused; listing still answers', async () => {
    expect(await h.asOwner('createWhatsAppTemplate', EDIT_TOKEN)).toEqual({
      status: 422,
      body: { code: 'rule_refused', message: NOT_CONNECTED_TEMPLATE },
    });
    expect(await h.asOwner('listWhatsAppTemplates', {})).toEqual({
      status: 200,
      body: { ok: true, items: [], nextCursor: null, pageSize: 50 },
    });
  });
});
describe('secret positions (EP-12-S11)', () => {
  it('takes the given positions, or the last variable of an edit token', () => {
    expect(secretPositions('edit_token', 'JGD: confirm edit to {{1}}. Token {{2}}', undefined)).toEqual([2]);
    expect(secretPositions('alert', 'Code {{1}} for {{2}}', [1, 1])).toEqual([1]);
    expect(secretPositions('wish', 'Happy birthday {{1}}', undefined)).toEqual([]);
  });
});
