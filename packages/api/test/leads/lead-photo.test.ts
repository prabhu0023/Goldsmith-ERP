/**
 * An optional photo on a manual lead (EP-28-S4 AC1, AC2, AC4, AC5): the production app with
 * in-memory file storage (EP-09). AC3 (the upload refusal sentence, form kept) is the EP-09 upload
 * check plus the web form.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addPiece, describeDb } from '../db/db-test-helpers.js';
import { jpeg } from '../files/test-images.js';
import { sessionCookie } from '../support/api-harness.js';
import { expectExactlyOne, releaseTogether } from '../support/concurrency.js';
import { type LeadsHarness, leadAudit, leadCount, startLeadsHarness } from './lead-test-helpers.js';
describeDb('a photo on a manual lead (EP-28-S4)', () => {
  let h: LeadsHarness;
  beforeAll(async () => {
    h = await startLeadsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const upload = async (session: string, name = 'choker.jpg'): Promise<string> => {
    const res = await fetch(`${h.base}/api/files?${new URLSearchParams({ name })}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', cookie: sessionCookie(session) },
      body: await jpeg(),
    });
    const body = (await res.json()) as { ok: boolean; id: string };
    expect(res.status).toBe(200);
    return body.id;
  };
  const create = (attachmentFileIds?: string[]) =>
    h.asStaff('createLead', { customerName: 'Mrs Nair', items: [{ name: 'Polki Choker', qty: 1 }], attachmentFileIds });
  const attachmentsOf = async (code: string) =>
    (
      await h.pool.query(
        `select f.code, a.role, a.position from attachments a
           join leads l on l.shop_id = a.shop_id and l.id = a.lead_id
           join stored_files f on f.shop_id = a.shop_id and f.id = a.file_id
          where l.shop_id = $1 and l.code = $2 order by a.position`,
        [h.shop.shopId, code],
      )
    ).rows;
  it('S4 AC1: a JPEG Rajesh uploaded is linked to the new lead as its reference picture', async () => {
    const file = await upload(h.session);
    const res = await create([file]);
    expect(res.status).toBe(200);
    const code = res.body.id as string;
    expect(await attachmentsOf(code)).toEqual([{ code: file, role: 'reference', position: 1 }]);
    const created = (await leadAudit(h, code)).find((e) => e.kind === 'lead_created');
    expect(created?.after_value).toMatchObject({ attachmentFileIds: [file] });
    expect((await leadAudit(h, code)).map((e) => e.kind).sort()).toEqual(['file_attached', 'lead_created']);
  });
  it('S4 AC2: with no photo the lead is stored with no attachment and no error', async () => {
    const res = await create();
    expect(res.status).toBe(200);
    expect(await attachmentsOf(res.body.id as string)).toEqual([]);
  });
  it('S4 AC4: Deepak opens the lead and gets a signed, expiring link; a karigar asking for it gets not_found', async () => {
    const file = await upload(h.session);
    const code = (await create([file])).body.id as string;
    const read = await h.asDeepak('readLead', { leadId: code });
    expect((read.body.lead as { attachmentFileIds: string[] }).attachmentFileIds).toEqual([file]);
    const links = await h.asDeepak('readFileLinks', { files: [{ fileId: file, size: 'thumbnail' }] });
    expect(links.status).toBe(200);
    expect(links.body.links).toEqual([{ fileId: file, size: 'thumbnail', url: expect.any(String), expiresAt: expect.any(String) }]);
    const karigar = await h.call('readFileLinks', { files: [{ fileId: file, size: 'thumbnail' }] }, { session: h.karigar });
    expect(karigar.status).toBe(404);
    expect(karigar.body.code).toBe('not_found');
  });
  it('S4 AC5: a file on a piece, on another lead, uploaded by someone else or unknown is refused and no lead is stored', async () => {
    const onPiece = await upload(h.session, 'piece.jpg');
    const pieceId = await addPiece(h.pool, h.shop, 'TAG-8841');
    await h.pool.query(
      `insert into attachments (shop_id, code, file_id, owner_type, piece_id, role, position, attached_by_name, attached_at)
       select $1, 'AT-2026-09001', f.id, 'piece', $3, 'photo', 1, 'Test', now() from stored_files f where f.shop_id = $1 and f.code = $2`,
      [h.shop.shopId, onPiece, pieceId],
    );
    const onLead = await upload(h.session, 'other-lead.jpg');
    expect((await create([onLead])).status).toBe(200);
    const deepaks = await upload(h.deepak, 'deepak.jpg');
    const fresh = await upload(h.session, 'fresh.jpg');
    for (const files of [[onPiece], [onLead], [deepaks], ['FILE-2026-99999'], [fresh, fresh]]) {
      const before = await leadCount(h);
      const res = await create(files);
      expect(res.status, JSON.stringify(files)).toBe(400);
      expect(res.body).toEqual({ code: 'validation', field: 'attachmentFileIds', message: 'Attach only a photo you uploaded for this lead.' });
      expect(await leadCount(h)).toBe(before);
    }
  });
  it('S4 AC5: two creates sending the same photo at once: one lead gets it, the other is refused', async () => {
    const photo = await upload(h.session, 'race.jpg');
    const before = await leadCount(h);
    const results = await releaseTogether([() => create([photo]), () => create([photo])]);
    const { losers } = expectExactlyOne(results);
    expect(losers[0]?.body).toEqual({ code: 'validation', field: 'attachmentFileIds', message: 'Attach only a photo you uploaded for this lead.' });
    expect(await leadCount(h)).toBe(before + 1);
    const attached = await h.pool.query(
      `select 1 from attachments a join stored_files f on f.shop_id = a.shop_id and f.id = a.file_id
        where f.shop_id = $1 and f.code = $2`,
      [h.shop.shopId, photo],
    );
    expect(attached.rowCount).toBe(1);
  });
});
