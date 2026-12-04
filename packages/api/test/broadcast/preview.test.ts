/**
 * Read Broadcast preview (EP-34-S6) over HTTP as Rajesh Verma: the message as the first opted-in
 * customer of the audience reads it, the pieces flag, the placeholder when nobody is opted in,
 * the approval of the template a send would use, and nothing written.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { FakeWhatsAppProvider } from '../whatsapp/fake-provider.js';
import {
  addNamed,
  addStockPiece,
  type BroadcastHarness,
  FESTIVE_TEXT,
  startBroadcastHarness,
  storeBroadcastTemplates,
  writeCounts,
} from './broadcast-test-helpers.js';

describeDb('Read Broadcast preview (EP-34-S6)', () => {
  let h: BroadcastHarness;
  beforeAll(async () => {
    h = await startBroadcastHarness();
    await addNamed(h, 'Priya Malhotra', 'VIP Bridal', true, 'CU-002');
    await addNamed(h, 'Meera', 'VIP Bridal', true, 'CU-701');
    await addNamed(h, 'Anita Rao', 'VIP Bridal', false, 'CU-702');
    await addNamed(h, 'Zoya Khan', 'Wholesale', false, 'CU-703');
    await addStockPiece(h, { tag: 'TAG-8841' });
    await storeBroadcastTemplates(h, 'approved', new FakeWhatsAppProvider(), ['festive']);
  }, 60_000);
  afterAll(async () => {
    await h?.close();
  });
  const draft = async (input: Record<string, unknown>) => (await h.asStaff('createBroadcastDraft', input)).body.id as string;
  const preview = (id: string) => h.asStaff('readBroadcastPreview', { broadcastId: id });

  it('AC1: VIP Bridal previews Meera, the first opted-in customer, with the festive text filled', async () => {
    const res = await preview(await draft({ audience: 'VIP Bridal', templateId: 'festive' }));
    expect(res).toEqual({
      status: 200,
      body: {
        ok: true,
        senderName: 'Jai Gulab Dev Jewellers',
        text: FESTIVE_TEXT.replace('{name}', 'Meera'),
        firstName: 'Meera',
        reachable: 2,
        hasPieces: false,
        waitingForApproval: false,
        nobodyWillReceive: false,
      },
    });
    expect(res.body.text).toMatch(/^Namaste Meera, our Deepavali bridal collection is now in the showroom/);
  });
  it('AC2: the pieces flag follows the attached pieces, and the pieces variant must be approved', async () => {
    const res = await preview(await draft({ audience: 'VIP Bridal', templateId: 'festive', pieceIds: ['TAG-8841'] }));
    expect(res.body).toMatchObject({ hasPieces: true, waitingForApproval: false });
    await h.pool.query(`update whatsapp_templates set status = 'pending' where shop_id = $1 and name = 'broadcast_festive_pieces'`, [h.shop.shopId]);
    const waiting = await preview(await draft({ audience: 'VIP Bridal', templateId: 'festive', pieceIds: ['TAG-8841'] }));
    expect(waiting.body.waitingForApproval).toBe(true);
    const plain = await preview(await draft({ audience: 'VIP Bridal', templateId: 'festive' }));
    expect(plain.body.waitingForApproval).toBe(false);
  });
  it('AC3: the preview reflects the draft as saved, filled by the send function', async () => {
    const id = await draft({ audience: 'VIP Bridal', templateId: 'new' });
    expect((await preview(id)).body.text).toMatch(/^Namaste Meera, new pieces/);
    expect((await preview(id)).body.waitingForApproval).toBe(true);
    await h.asStaff('updateBroadcastDraft', { broadcastId: id, version: 1, audience: 'Wholesale' });
    const changed = await preview(id);
    expect(changed.body).toMatchObject({ reachable: 0, nobodyWillReceive: true });
  });
  it('AC4: nobody opted in: the name is Customer and the preview says nobody will receive it', async () => {
    const res = await preview(await draft({ audience: 'Wholesale', templateId: 'festive' }));
    expect(res.body).toMatchObject({
      firstName: 'Customer',
      text: FESTIVE_TEXT.replace('{name}', 'Customer'),
      reachable: 0,
      nobodyWillReceive: true,
    });
  });
  it('AC5: a preview writes nothing and sends nothing, and returns one first name only', async () => {
    const id = await draft({ audience: 'VIP Bridal', templateId: 'festive' });
    const before = await writeCounts(h);
    const res = await preview(id);
    expect(await writeCounts(h)).toEqual(before);
    expect(JSON.stringify(res.body)).not.toMatch(/Priya|Anita|\+91|CU-\d/);
  });
  it('a draft with no template previews an empty message and waits for approval', async () => {
    const res = await preview(await draft({ audience: 'VIP Bridal' }));
    expect(res.body).toMatchObject({ text: '', waitingForApproval: true });
  });
  it('an unknown broadcast is not found and a karigar is refused', async () => {
    expect((await preview('BC-2026-9999')).status).toBe(404);
    expect((await h.call('readBroadcastPreview', { broadcastId: 'BC-2026-0001' }, { session: h.karigar })).status).toBe(403);
  });
});
