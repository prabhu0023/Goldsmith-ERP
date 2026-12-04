/**
 * Create and Revoke the public showcase link (EP-34-S14a) over HTTP as Rajesh Verma on a clock the
 * test moves, with a FakeWhatsAppProvider (never Meta). The link is `${APP_URL}/showcase#t=<token>`;
 * the token is derived, only its SHA-256 is stored, and no table, audit entry, job payload or
 * stored message holds it. The rate limit of AC5 is in test/security/showcase-rate-limit.test.ts.
 */
import { createHash } from 'node:crypto';
import { SHOWCASE_LINK_DAYS } from '@goldsmith/shared';
import { expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { outboundOf } from '../whatsapp/whatsapp-test-helpers.js';
import {
  addNamed,
  addStockPiece,
  type BroadcastClockHarness,
  derivedToken,
  keepSignedIn,
  ledgerForOptedIn,
  readPublic,
  runBroadcastJobs,
  startBroadcastClockHarness,
  storeShowcaseTemplate,
  TEST_APP_URL,
  tokenOfUrl,
  writeCounts,
} from './broadcast-test-helpers.js';
async function withShop(fn: (h: BroadcastClockHarness) => Promise<void>): Promise<void> {
  const h = await startBroadcastClockHarness();
  try {
    await storeShowcaseTemplate(h, 'approved', h.fake);
    await fn(h);
  } finally {
    await h.close();
  }
}
const DAY_MS = 24 * 60 * 60 * 1000;
/** A showcase draft of two in-stock pieces; returns its code and version. */
async function draftOf(h: BroadcastClockHarness, tags: string[] = ['TAG-5001', 'TAG-5002']): Promise<{ id: string; version: number }> {
  for (const tag of tags) await addStockPiece(h, { tag, name: `Kundan ${tag.slice(-4)}`, style: 'Choker' });
  const res = await h.asStaff('createShowcaseDraft', { pieceIds: tags });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return { id: res.body.id as string, version: await versionOf(h, res.body.id as string) };
}
const versionOf = async (h: BroadcastClockHarness, id: string): Promise<number> =>
  (await h.asStaff('readShowcaseDraft', { showcaseId: id })).body.version as number;
const makeLink = async (h: BroadcastClockHarness, d: { id: string; version: number }) => h.asStaff('createShowcaseLink', { showcaseId: d.id, version: d.version });
/** Every table's rows as text that hold `needle`, by table name. */
async function tablesHolding(h: BroadcastClockHarness, needle: string): Promise<string[]> {
  const { rows } = await h.pool.query<{ table_name: string }>(
    `select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name`,
  );
  const found: string[] = [];
  for (const { table_name } of rows) {
    const hit = await h.pool.query(`select 1 from "${table_name}" t where t::text like $1 limit 1`, [`%${needle}%`]);
    if (hit.rows.length > 0) found.push(table_name);
  }
  return found;
}
describeDb('Create a showcase link (EP-34-S14a)', () => {
  it('answers the address and a 14-day expiry, and stores only the SHA-256 of the token', () =>
    withShop(async (h) => {
      const d = await draftOf(h);
      const res = await makeLink(h, d);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body).toEqual({
        ok: true,
        id: d.id,
        url: expect.stringMatching(new RegExp(`^${TEST_APP_URL}/showcase#t=[\\w-]{43}$`)),
        expiresAt: new Date(h.clock.now().getTime() + SHOWCASE_LINK_DAYS * DAY_MS).toISOString(),
      });
      expect(SHOWCASE_LINK_DAYS).toBe(14);
      const token = tokenOfUrl(res.body.url as string);
      expect(token).toBe(await derivedToken(h, d.id));
      const row = await h.pool.query(`select public_link_token_hash, link_seq, link_expires_at, revoked_at from showcases where shop_id = $1 and code = $2`, [h.shop.shopId, d.id]);
      expect(row.rows).toEqual([
        {
          public_link_token_hash: createHash('sha256').update(token).digest('hex'),
          link_seq: 1,
          link_expires_at: new Date(h.clock.now().getTime() + 14 * DAY_MS),
          revoked_at: null,
        },
      ]);
      // The draft read shows the expiry and no revocation, never the address.
      const read = await h.asStaff('readShowcaseDraft', { showcaseId: d.id });
      expect(read.body).toMatchObject({ linkExpiresAt: new Date(h.clock.now().getTime() + 14 * DAY_MS).toISOString(), linkRevokedAt: null });
      expect(JSON.stringify(read.body)).not.toContain(token);
    }));
  it('AC1, AC2: the raw token is in no table, no audit entry, no job payload and no stored message, and the audit entry holds the reference only', () =>
    withShop(async (h) => {
      const { code } = await addNamed(h, 'Priya Malhotra', 'VIP Bridal', true, 'CU-002');
      await ledgerForOptedIn(h);
      const d = await draftOf(h);
      const made = await makeLink(h, d);
      const token = tokenOfUrl(made.body.url as string);
      // Send the showcase to one person: the message carries the link; its stored copy must not.
      const sendAt = await h.asStaff('readShowcaseDraft', { showcaseId: d.id });
      const sent = await h.asStaff('sendShowcase', { showcaseId: d.id, version: sendAt.body.version, to: { kind: 'one', customerId: code } }, 'k-link-1');
      expect(sent.status, JSON.stringify(sent.body)).toBe(200);
      expect(await runBroadcastJobs(h)).toBe(1);
      const delivered = h.fake.delivered;
      expect(delivered).toHaveLength(1);
      const sentToken = tokenOfUrl(delivered[0].text.split('See the pieces: ')[1]);
      // sendShowcase made a new link, so the earlier address is replaced and the token of the message is the current one.
      expect(sentToken).toBe(await derivedToken(h, d.id));
      for (const secret of [token, sentToken]) {
        expect(await tablesHolding(h, secret), secret).toEqual([]);
        expect(await tablesHolding(h, `showcase#t=${secret}`)).toEqual([]);
      }
      const stored = await outboundOf(h.pool, h.shop);
      expect(JSON.stringify(stored.map((m) => m.variables))).toContain(d.id);
      expect(JSON.stringify(stored)).not.toMatch(/#t=|showcase#/);
      const audit = await h.pool.query(
        `select kind, entity_type, entity_id, token_reference, summary, before_value, after_value from audit_entries
          where shop_id = $1 and kind = 'showcase_link_created'`,
        [h.shop.shopId],
      );
      expect(audit.rows).toEqual([
        {
          kind: 'showcase_link_created',
          entity_type: 'showcase',
          entity_id: d.id,
          token_reference: `${d.id}#1`,
          summary: `Public link 1 made for showcase ${d.id}`,
          before_value: null,
          after_value: { sequence: 1, expiresAt: made.body.expiresAt, pieceIds: ['TAG-5001', 'TAG-5002'] },
        },
      ]);
    }));
  it('a second Copy a link while the link is open answers the same address and expiry and writes nothing', () =>
    withShop(async (h) => {
      const d = await draftOf(h);
      const first = await makeLink(h, d);
      const current = { id: d.id, version: await versionOf(h, d.id) };
      const before = await writeCounts(h);
      h.clock.advance(3 * DAY_MS);
      await keepSignedIn(h);
      const again = await makeLink(h, current);
      expect(again).toEqual(first);
      expect(await writeCounts(h)).toEqual(before);
      // The link a person already holds still opens.
      expect((await readPublic(h, tokenOfUrl(first.body.url as string))).status).toBe(200);
    }));
  it('an expired link gets a new one with a new expiry, and the old address stays dead', () =>
    withShop(async (h) => {
      const d = await draftOf(h);
      const first = await makeLink(h, d);
      h.clock.advance(14 * DAY_MS);
      await keepSignedIn(h);
      const stale = { id: d.id, version: await versionOf(h, d.id) };
      const second = await makeLink(h, stale);
      expect(second.status, JSON.stringify(second.body)).toBe(200);
      expect(second.body.url).not.toBe(first.body.url);
      expect(second.body.expiresAt).toBe(new Date(h.clock.now().getTime() + 14 * DAY_MS).toISOString());
      expect((await readPublic(h, tokenOfUrl(first.body.url as string))).status).toBe(404);
      expect((await readPublic(h, tokenOfUrl(second.body.url as string))).status).toBe(200);
    }));
  it('AC4: nothing in stock is refused with the plain sentence and nothing is written', () =>
    withShop(async (h) => {
      const d = await draftOf(h);
      await h.pool.query(`update pieces set status = 'billed' where shop_id = $1 and tag_no in ('TAG-5001', 'TAG-5002')`, [h.shop.shopId]);
      const before = await writeCounts(h);
      const res = await makeLink(h, d);
      expect(res).toEqual({ status: 422, body: { code: 'rule_refused', message: 'None of these pieces are in stock now.' } });
      expect(await writeCounts(h)).toEqual(before);
      const row = await h.pool.query(`select public_link_token_hash, link_seq from showcases where shop_id = $1`, [h.shop.shopId]);
      expect(row.rows).toEqual([{ public_link_token_hash: null, link_seq: 0 }]);
    }));
  it('one piece sold, another still in stock: the link is made', () =>
    withShop(async (h) => {
      const d = await draftOf(h);
      await h.pool.query(`update pieces set status = 'billed' where shop_id = $1 and tag_no = 'TAG-5001'`, [h.shop.shopId]);
      expect((await makeLink(h, d)).status).toBe(200);
    }));
  it('an older version is a conflict; an unknown showcase is not found; a bad input is a validation error; a karigar is refused', () =>
    withShop(async (h) => {
      const d = await draftOf(h);
      const stale = await h.asStaff('createShowcaseLink', { showcaseId: d.id, version: d.version + 5 });
      expect(stale.status).toBe(409);
      expect(stale.body).toMatchObject({ code: 'conflict' });
      expect((await h.asStaff('createShowcaseLink', { showcaseId: 'SC-2026-9999', version: 1 })).status).toBe(404);
      expect((await h.asStaff('createShowcaseLink', { showcaseId: d.id })).status).toBe(400);
      expect((await h.asStaff('createShowcaseLink', { showcaseId: d.id, version: 0 })).status).toBe(400);
      const karigar = await h.call('createShowcaseLink', { showcaseId: d.id, version: d.version }, { session: h.karigar });
      expect(karigar).toEqual({ status: 403, body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' } });
      const owner = await h.asOwner('createShowcaseLink', { showcaseId: d.id, version: d.version });
      expect(owner.status, JSON.stringify(owner.body)).toBe(200);
    }));
});
describeDb('Revoke a showcase link (EP-34-S14a)', () => {
  it('AC3: revoking stops the link at once, with the same page as any other dead link, and is audited with the reference only', () =>
    withShop(async (h) => {
      const d = await draftOf(h);
      const made = await makeLink(h, d);
      const token = tokenOfUrl(made.body.url as string);
      expect((await readPublic(h, token)).status).toBe(200);
      const revoked = await h.asStaff('revokeShowcaseLink', { showcaseId: d.id });
      expect(revoked).toEqual({ status: 200, body: { ok: true } });
      const after = await readPublic(h, token);
      expect(after.status).toBe(404);
      expect(after.body).toEqual({ ok: false, code: 'not_found', message: 'This showcase is no longer available.' });
      const read = await h.asStaff('readShowcaseDraft', { showcaseId: d.id });
      expect(read.body.linkRevokedAt).toBe(h.clock.now().toISOString());
      const audit = await h.pool.query(`select entity_id, token_reference, summary, before_value, after_value from audit_entries where shop_id = $1 and kind = 'showcase_link_revoked'`, [h.shop.shopId]);
      expect(audit.rows).toEqual([
        {
          entity_id: d.id,
          token_reference: `${d.id}#1`,
          summary: `Public link 1 of showcase ${d.id} revoked`,
          before_value: { revokedAt: null },
          after_value: { sequence: 1, revokedAt: h.clock.now().toISOString() },
        },
      ]);
      expect(await tablesHolding(h, token)).toEqual([]);
    }));
  it('a link already revoked, or never made, is refused with a plain sentence and nothing changes', () =>
    withShop(async (h) => {
      const d = await draftOf(h);
      const never = await h.asStaff('revokeShowcaseLink', { showcaseId: d.id });
      expect(never).toEqual({ status: 422, body: { code: 'rule_refused', message: 'This showcase has no link to revoke.' } });
      await makeLink(h, d);
      expect((await h.asStaff('revokeShowcaseLink', { showcaseId: d.id })).status).toBe(200);
      const before = await writeCounts(h);
      const twice = await h.asStaff('revokeShowcaseLink', { showcaseId: d.id });
      expect(twice).toEqual({ status: 422, body: { code: 'rule_refused', message: 'This link was already revoked.' } });
      expect(await writeCounts(h)).toEqual(before);
    }));
  it('after a revoke a new link can be made; the old address stays dead and the new one opens', () =>
    withShop(async (h) => {
      const d = await draftOf(h);
      const first = await makeLink(h, d);
      await h.asStaff('revokeShowcaseLink', { showcaseId: d.id });
      const second = await makeLink(h, { id: d.id, version: await versionOf(h, d.id) });
      expect(second.status, JSON.stringify(second.body)).toBe(200);
      expect(second.body.url).not.toBe(first.body.url);
      expect((await readPublic(h, tokenOfUrl(first.body.url as string))).status).toBe(404);
      expect((await readPublic(h, tokenOfUrl(second.body.url as string))).status).toBe(200);
      const read = await h.asStaff('readShowcaseDraft', { showcaseId: d.id });
      expect(read.body.linkRevokedAt).toBeNull();
    }));
  it('an unknown showcase is not found, an empty input is a validation error, a karigar is refused, and the owner may revoke', () =>
    withShop(async (h) => {
      const d = await draftOf(h);
      await makeLink(h, d);
      expect((await h.asStaff('revokeShowcaseLink', { showcaseId: 'SC-2026-9999' })).status).toBe(404);
      expect((await h.asStaff('revokeShowcaseLink', {})).status).toBe(400);
      const karigar = await h.call('revokeShowcaseLink', { showcaseId: d.id }, { session: h.karigar });
      expect(karigar).toEqual({ status: 403, body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' } });
      expect((await h.asOwner('revokeShowcaseLink', { showcaseId: d.id })).status).toBe(200);
    }));
});
