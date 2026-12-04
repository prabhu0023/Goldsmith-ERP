/**
 * The public showcase read (EP-34-S14b): `POST /api/showcase/read` with the token in the body, no
 * session. A valid link shows name, purity, style, pure gold and a photo address only; a piece
 * that is sold is gone on the next read; an expired, revoked, unknown or altered token all answer
 * the same 404 body. Time is the test clock.
 */
import { publicShowcaseResult } from '@goldsmith/shared';
import { expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import {
  addStockPiece,
  type BroadcastClockHarness,
  keepSignedIn,
  readPublic,
  startBroadcastClockHarness,
  tokenOfUrl,
} from './broadcast-test-helpers.js';
const DAY_MS = 24 * 60 * 60 * 1000;
const GONE = { ok: false, code: 'not_found', message: 'This showcase is no longer available.' };
async function withShop(fn: (h: BroadcastClockHarness) => Promise<void>): Promise<void> {
  const h = await startBroadcastClockHarness();
  try {
    await fn(h);
  } finally {
    await h.close();
  }
}
const SPECS = [
  { tag: 'TAG-8841', name: 'Antique Kundan Choker', style: 'Choker', purity: '22K', pure: 500000, photo: true },
  { tag: 'TAG-8802', name: 'Temple Haram', style: 'Haram', purity: '22K', pure: 400000, photo: false },
  { tag: 'TAG-7521', name: 'Bridal Necklace', style: 'Necklace', purity: '18K', pure: 427800, photo: false },
  { tag: 'TAG-7001', name: 'Jhumka Pair', style: 'Jhumka', purity: '22K', pure: 400000, photo: false },
];
/** Four pieces (172.7800 g of pure gold) in a showcase with a link; returns the code and the token. */
async function linkedShowcase(h: BroadcastClockHarness, specs = SPECS): Promise<{ id: string; token: string }> {
  for (const s of specs) {
    await addStockPiece(h, { tag: s.tag, name: s.name, style: s.style, purity: s.purity, grossUnits: s.pure + 70000, stoneUnits: 70000, photo: s.photo });
  }
  const draft = await h.asStaff('createShowcaseDraft', { pieceIds: specs.map((s) => s.tag) });
  expect(draft.status, JSON.stringify(draft.body)).toBe(200);
  const version = (await h.asStaff('readShowcaseDraft', { showcaseId: draft.body.id })).body.version;
  const link = await h.asStaff('createShowcaseLink', { showcaseId: draft.body.id, version });
  expect(link.status, JSON.stringify(link.body)).toBe(200);
  return { id: draft.body.id as string, token: tokenOfUrl(link.body.url as string) };
}
describeDb('Read the public showcase (EP-34-S14b)', () => {
  it('AC1: four pieces with name, purity, style and four-decimal pure gold only, in showcase order, with no session', () =>
    withShop(async (h) => {
      const { token } = await linkedShowcase(h);
      const res = await readPublic(h, token);
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      const parsed = publicShowcaseResult.parse(res.body);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      expect(parsed.pieces.map((p) => [p.name, p.purity, p.style, p.pureGoldG])).toEqual([
        ['Antique Kundan Choker', '22K', 'Choker', '50.0000'],
        ['Temple Haram', '22K', 'Haram', '40.0000'],
        ['Bridal Necklace', '18K', 'Necklace', '42.7800'],
        ['Jhumka Pair', '22K', 'Jhumka', '40.0000'],
      ]);
      expect(parsed.expiresAt).toBe(new Date(h.clock.now().getTime() + 14 * DAY_MS).toISOString());
      // Exactly these keys, nothing else, and a signed photo address only where there is a photo.
      for (const p of res.body.pieces as Array<Record<string, unknown>>) expect(Object.keys(p).sort()).toEqual(['name', 'photoUrl', 'pureGoldG', 'purity', 'style']);
      expect(Object.keys(res.body).sort()).toEqual(['expiresAt', 'ok', 'pieces']);
      expect(parsed.pieces.map((p) => p.photoUrl === null)).toEqual([false, true, true, true]);
      expect(parsed.pieces[0].photoUrl).toMatch(/^\/api\/files\/FILE-[\w-]+\/display\?exp=\d+&sig=[\w-]{43}$/);
      expect(res.text).not.toMatch(/price|value|inr|₹|TAG-|huid|phone|customer/i);
    }));
  it('the request log holds no token', () =>
    withShop(async (h) => {
      const { token } = await linkedShowcase(h);
      h.logLines.length = 0;
      expect((await readPublic(h, token)).status).toBe(200);
      expect((await readPublic(h, `${token.slice(0, -1)}x`)).status).toBe(404);
      await new Promise((resolve) => setTimeout(resolve, 100));
      const lines = h.logLines.filter((l) => l.includes('/api/showcase/read'));
      expect(lines.length).toBeGreaterThan(0);
      expect(h.logLines.join('\n')).not.toContain(token);
      expect(h.logLines.join('\n')).not.toMatch(/#t=/);
    }));
  it('AC2 (epic AC5): a sold piece is gone on the next read, the others stay; a scrapped one too', () =>
    withShop(async (h) => {
      const { token } = await linkedShowcase(h);
      const names = async () => ((await readPublic(h, token)).body.pieces as Array<{ name: string }>).map((p) => p.name);
      expect(await names()).toHaveLength(4);
      await h.pool.query(`update pieces set status = 'billed' where shop_id = $1 and tag_no = 'TAG-8802'`, [h.shop.shopId]);
      expect(await names()).toEqual(['Antique Kundan Choker', 'Bridal Necklace', 'Jhumka Pair']);
      await h.pool.query(`update pieces set status = 'scrapped' where shop_id = $1 and tag_no = 'TAG-7001'`, [h.shop.shopId]);
      expect(await names()).toEqual(['Antique Kundan Choker', 'Bridal Necklace']);
    }));
  it('AC3: expired (at the expiry instant and after) and revoked answer the same page as a live link never would', () =>
    withShop(async (h) => {
      const { id, token } = await linkedShowcase(h);
      h.clock.advance(14 * DAY_MS - 1);
      expect((await readPublic(h, token)).status).toBe(200);
      h.clock.advance(1);
      const expired = await readPublic(h, token);
      expect(expired.status).toBe(404);
      expect(expired.body).toEqual(GONE);
      h.clock.advance(30 * DAY_MS);
      expect((await readPublic(h, token)).text).toBe(expired.text);
      // A revoked link: make a fresh one (the old one expired), then revoke it.
      await keepSignedIn(h);
      const version = (await h.asStaff('readShowcaseDraft', { showcaseId: id })).body.version;
      const fresh = tokenOfUrl((await h.asStaff('createShowcaseLink', { showcaseId: id, version })).body.url as string);
      expect((await readPublic(h, fresh)).status).toBe(200);
      await h.asStaff('revokeShowcaseLink', { showcaseId: id });
      const revoked = await readPublic(h, fresh);
      expect(revoked.status).toBe(expired.status);
      expect(revoked.text).toBe(expired.text);
    }));
  it('AC4: a made-up, altered, empty, missing or oversized token answers the same status and body as an expired one', () =>
    withShop(async (h) => {
      const { token } = await linkedShowcase(h);
      h.clock.advance(15 * DAY_MS);
      const expired = await readPublic(h, token);
      expect(expired.status).toBe(404);
      const altered = `${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`;
      for (const bad of ['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', altered, '', 'x', 'not a token!', 42, null, 'a'.repeat(5000), ["x"], { a: 1 }]) {
        const res = await readPublic(h, bad);
        expect([res.status, res.text], JSON.stringify(bad).slice(0, 40)).toEqual([expired.status, expired.text]);
      }
      const missing = await fetch(`${h.base}/api/showcase/read`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      expect([missing.status, await missing.text()]).toEqual([expired.status, expired.text]);
    }));
  it('a showcase whose pieces are all sold still answers a live link with no pieces', () =>
    withShop(async (h) => {
      const { token } = await linkedShowcase(h);
      await h.pool.query(`update pieces set status = 'billed' where shop_id = $1`, [h.shop.shopId]);
      const res = await readPublic(h, token);
      expect(res.status).toBe(200);
      expect(res.body.pieces).toEqual([]);
    }));
  it('AC5 (server part): 36 pieces answer well under 2 seconds', () =>
    withShop(async (h) => {
      const specs = Array.from({ length: 36 }, (_, i) => ({
        tag: `TAG-${6000 + i}`,
        name: `Piece ${i + 1}`,
        style: 'Choker',
        purity: '22K',
        pure: 100000 + i,
        photo: i % 3 === 0,
      }));
      // A showcase holds at most 50 pieces, so 36 is allowed.
      const { token } = await linkedShowcase(h, specs);
      const started = performance.now();
      const res = await readPublic(h, token);
      const elapsed = performance.now() - started;
      expect(res.status).toBe(200);
      expect(res.body.pieces).toHaveLength(36);
      expect(elapsed).toBeLessThan(1000);
    }));
});
