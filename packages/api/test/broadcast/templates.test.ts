/**
 * List Message templates (EP-34-S4) over HTTP as Rajesh Verma: Festive preview, New arrivals and
 * Blank with their fixed text, the Meta approval of each and whether it can be picked; {name} is
 * filled with the first name by the function a send uses; a pending template is not selectable.
 */
import { fillBroadcastName } from '@goldsmith/shared';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { FakeWhatsAppProvider } from '../whatsapp/fake-provider.js';
import { type BroadcastHarness, FESTIVE_TEXT, NEW_TEXT, startBroadcastHarness, storeBroadcastTemplates } from './broadcast-test-helpers.js';

interface Item {
  id: string;
  label: string;
  text: string;
  approval: string;
  approvalLine: string;
  selectable: boolean;
}
describeDb('List Message templates (EP-34-S4)', () => {
  let h: BroadcastHarness;
  beforeEach(async () => {
    h = await startBroadcastHarness();
  }, 60_000);
  afterEach(async () => {
    await h?.close();
  });
  const list = async (): Promise<Item[]> => {
    const res = await h.asStaff('listBroadcastTemplates', {});
    expect(res.status).toBe(200);
    return res.body.items as Item[];
  };

  it('AC1: Festive preview, New arrivals and Blank are listed with their stored text, the catalogue template is not', async () => {
    const items = await list();
    expect(items.map((i) => i.label)).toEqual(['Festive preview', 'New arrivals', 'Blank']);
    expect(items.map((i) => i.id)).toEqual(['festive', 'new', 'blank']);
    expect(items[0].text).toBe(FESTIVE_TEXT);
    expect(items[2].text).toBe('');
  });
  it('AC2: New arrivals reads the agreed sentence', async () => {
    expect((await list())[1].text).toBe(
      'Namaste {name}, new pieces have just arrived at Jai Gulab Dev. Come and see them whenever you are free.',
    );
  });
  it('AC3: the same function fills Meera and Priya Malhotra', async () => {
    const text = (await list())[1].text;
    expect(fillBroadcastName(text, 'Meera')).toMatch(/^Namaste Meera, new pieces/);
    expect(fillBroadcastName(text, 'Priya Malhotra')).toMatch(/^Namaste Priya, new pieces/);
    expect(fillBroadcastName(text, 'Priya Malhotra')).toBe(NEW_TEXT.replace('{name}', 'Priya'));
  });
  it('AC5: a template not yet approved is marked Waiting for WhatsApp approval and cannot be picked', async () => {
    await storeBroadcastTemplates(h, 'pending');
    const items = await list();
    for (const item of items) {
      expect(item).toMatchObject({ approvalLine: 'Waiting for WhatsApp approval', selectable: false });
    }
    expect(items.map((i) => i.approval)).toEqual(['pending', 'pending', 'not_registered']);
  });
  it('a template with no WhatsApp row is not_registered, an approved one is selectable, Blank never is', async () => {
    expect((await list()).map((i) => i.approval)).toEqual(['not_registered', 'not_registered', 'not_registered']);
    await storeBroadcastTemplates(h, 'approved', new FakeWhatsAppProvider(), ['new']);
    const items = await list();
    expect(items[0]).toMatchObject({ approval: 'not_registered', selectable: false });
    expect(items[1]).toMatchObject({ approval: 'approved', approvalLine: 'Approved by WhatsApp', selectable: true });
    expect(items[2]).toMatchObject({ approval: 'not_registered', selectable: false, approvalLine: 'Waiting for WhatsApp approval' });
  });
  it('a rejected template is not selectable', async () => {
    await storeBroadcastTemplates(h, 'rejected');
    expect((await list())[0]).toMatchObject({ approval: 'rejected', selectable: false });
  });
  it('a karigar is refused and the texts carry no price', async () => {
    expect((await h.call('listBroadcastTemplates', {}, { session: h.karigar })).status).toBe(403);
    expect(JSON.stringify(await list())).not.toMatch(/₹|rupee|price/i);
  });
});
