import { LIVE_CATALOGUE, SETTING_DEFAULTS, SETTING_MESSAGES } from '@goldsmith/shared';
import type { LiveEnvelope } from '@goldsmith/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { canOpenRoute, navFor } from '../../nav';
import { createActionController } from '../../query/action-controller';
import { queriesForEvent } from '../../query/event-query-map';
import { createQueryClient, defineQuery } from '../../query/query-client';
import { fail, fakeApi, fakeTimers, flush, networkFail, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { ValueSlot } from '../ui/ValueSlot';
import { AutoSendWishesSwitch, AutoSendWishesView } from './AutoSendWishesSwitch';
import { ageingValue, draftAfterSave, numberValue, setSettingAction, settingsQuery } from './settings-queries';
import type { SettingChange, SettingsRead } from './settings-queries';
import { AgeingField, MetalPoolField, PricingField, SettingChanges, ShopSettings } from './ShopSettings';
import { ChannelsField, LeadHoursField, ShopRules } from './ShopRules';
import type { SaveHandle } from './ShopRules';

const read = (over: Partial<SettingsRead['settings']> = {}, version = 1): SettingsRead => ({
  ok: true,
  settings: { ...SETTING_DEFAULTS, ...over },
  leadSlaCounting: 'clock_hours',
  version,
  updatedAt: version > 1 ? '2026-11-21T10:00:00.000Z' : null,
  updatedBy: version > 1 ? 'Sanjay Seth' : null,
  location: { name: 'Main shop' },
});

const change: SettingChange = {
  id: '6f1c2a34-0b6e-4c9a-9d3e-2f5b8a7c1d10',
  at: '2026-11-21T10:00:00.000Z',
  atLocal: '2026-11-21T15:30:00.000+05:30',
  key: 'leadSlaHours',
  before: 8,
  after: 6,
  actorName: 'Sanjay Seth',
  summary: 'leadSlaHours 8 → 6',
};

const changesQuery = defineQuery({ op: 'listSettingChanges', input: {} });
type Answer = ReturnType<typeof ok>;

/** A cache whose settings read (and history) answer in turn, already asked once. */
async function cacheWith(settings: Answer[], history: Answer = ok({ ok: true, items: [change], nextCursor: null, pageSize: 50 })) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  let n = 0;
  fake.on('readSettings', () => settings[Math.min(n++, settings.length - 1)]);
  fake.on('listSettingChanges', () => history);
  queries.subscribe(settingsQuery, () => {});
  queries.subscribe(changesQuery, () => {});
  await flush();
  return { fake, queries, clock };
}

/** A save handle in a given state, for the field components. */
const handle = (over: Partial<SaveHandle> = {}): SaveHandle => ({
  save: async () => ({ ok: true, data: { ok: true }, refetchFailed: false }),
  retry: () => {},
  busy: false,
  refusal: null,
  maybeNotSaved: false,
  ...over,
});

const settingsChanged = (key: string, version: number): LiveEnvelope => ({
  seq: 1,
  name: LIVE_CATALOGUE['settings.changed'].name,
  entityType: 'setting',
  entityId: key,
  entityVersion: version,
  emittedAt: '2026-11-21T10:00:00.000Z',
  audience: { channels: ['role:owner'] },
});

describe('shop settings page (EP-13-S13)', () => {
  it('EP-13-S13 AC1: the owner sees every key from Read Settings and the change history', async () => {
    const { queries } = await cacheWith([ok(read({ ageingThresholdDays: 90 }, 4))]);
    const html = renderAs('Sanjay Seth', 'owner', <ShopSettings />, { queries });
    for (const text of [
      'Shop settings',
      'Jai Gulab Dev, Main showroom',
      'Main shop',
      'Sanjay Seth',
      'A lead is late after',
      'hours (clock hours)',
      'value="8"',
      'Who hears about a late lead',
      'Staff first, then me',
      'Only me',
      'How it reaches me',
      'WhatsApp',
      'In the app',
      'Email',
      'Code before a tag edit',
      'Staff must get your WhatsApp code first.',
      'Notices for staff and karigars',
      'How staff hear',
      'How karigars hear',
      'Send wishes automatically at 9 am',
      'Gold sitting too long after',
      '90 days in stock',
      'Pricing · Off',
      'Metal pool · Off',
      'href="#change-history"',
      'See the change history',
      'Change history',
      'leadSlaHours 8 → 6',
    ]) {
      expect(html).toContain(text);
    }
    expect(html).toMatch(/role="radio" aria-checked="true"[^>]*>Staff first, then me/);
    expect(html).toMatch(/role="switch" aria-checked="false"[^>]*><span[^>]*><\/span>Email/);
  });

  it('EP-13-S13 AC2: while Read Settings has not answered a loading line shows; a failed read offers Try again', async () => {
    const loading = renderAs('Sanjay Seth', 'owner', <ShopSettings />);
    expect(loading).toContain('Loading the shop settings…');
    expect(loading).not.toContain('A lead is late after');
    const { queries } = await cacheWith([networkFail() as Answer], networkFail() as Answer);
    const html = renderAs('Sanjay Seth', 'owner', <ShopSettings />, { queries });
    expect(html).toContain('The shop settings could not be loaded.');
    expect(html).toContain('The change history could not be loaded.');
    expect(html).toMatch(/<button[^>]*>Try again<\/button>/);
  });

  it('EP-13-S13 AC3, EP-13-S4 AC2: 0.5 hours is refused with the server sentence beside the field, which goes back to the stored 8', async () => {
    const { fake, queries } = await cacheWith([ok(read())]);
    fake.on('setSetting', () => fail('rule_refused', SETTING_MESSAGES.leadTimerMin));
    const controller = createActionController({ def: setSettingAction, api: fake.api, queries, newKey: () => 'k-1' });
    const result = await controller.run({ key: 'leadSlaHours', value: numberValue('0.5'), version: 1 });
    expect(fake.callsOf('setSetting')[0].input).toEqual({ key: 'leadSlaHours', value: 0.5, version: 1 });
    expect(result).toMatchObject({ ok: false, code: 'rule_refused', message: 'The lead timer must be at least 1 hour.' });
    expect(draftAfterSave(result, '0.5')).toBeNull();
    const html = renderToStaticMarkup(<LeadHoursField stored={8} handle={handle({ refusal: controller.getSnapshot().refusal })} />);
    expect(html).toContain('value="8"');
    expect(html).toContain('The lead timer must be at least 1 hour.');
    expect(html).toContain('role="alert"');
    // A save that may not have reached the server keeps what was typed, for Try again.
    expect(draftAfterSave({ ok: false, code: 'internal', message: 'x', network: true }, '6')).toBe('6');
  });

  it('EP-13-S13 AC4: staff have no Shop settings in the rail, cannot open the route, and a direct render shows no controls', () => {
    expect(navFor('staff').flatMap((s) => s.items.map((i) => i.label))).not.toContain('Shop settings');
    expect(navFor('owner').flatMap((s) => s.items.map((i) => i.id))).toContain('shop-settings');
    expect(canOpenRoute('staff', 'shop-settings')).toBe(false);
    expect(canOpenRoute('karigar', 'shop-settings')).toBe(false);
    expect(canOpenRoute('owner', 'shop-settings')).toBe(true);
    const html = renderAs('Rajesh Verma', 'staff', <ShopSettings />);
    expect(html).toContain('Only the owner can change the shop rules.');
    expect(html).not.toContain('role="switch"');
    expect(html).not.toContain('A lead is late after');
  });

  it('EP-13-S13 AC5, EP-13-S14 AC1: "Setting changed" from another session refetches the rules and the field shows the new value', async () => {
    const { fake, queries, clock } = await cacheWith([ok(read()), ok(read({ leadSlaHours: 6 }, 2))]);
    expect(renderAs('Sanjay Seth', 'owner', <ShopSettings />, { queries })).toContain('value="8"');
    queries.invalidate(queriesForEvent(settingsChanged('leadSlaHours', 2), { userId: 'u-owner' }));
    await clock.advance(300);
    expect(fake.callsOf('readSettings')).toHaveLength(2);
    expect(fake.callsOf('listSettingChanges')).toHaveLength(2);
    const html = renderAs('Sanjay Seth', 'owner', <ShopSettings />, { queries });
    expect(html).toContain('value="6"');
    expect(html).not.toContain('value="8"');
  });

  it('EP-13-S3 AC4: the history shows key, change, actor and shop time; an empty history says so', () => {
    const html = renderToStaticMarkup(<SettingChanges changes={[change]} />);
    for (const text of ['Lead timer', 'leadSlaHours 8 → 6', 'Sanjay Seth', '21 Nov 2026, 15:30 IST']) expect(html).toContain(text);
    expect(renderToStaticMarkup(<SettingChanges changes={[]} />)).toContain('No rule has been changed yet.');
  });
});

describe('the rules on the settings page (EP-13-S6 to S9)', () => {
  it('EP-13-S8 AC1, AC3: an empty ageing threshold shows "Not set" and no Clear; a set one offers Clear, which saves null', () => {
    const empty = renderToStaticMarkup(<AgeingField stored={null} handle={handle()} />);
    expect(empty).toContain('Not set');
    expect(empty).toContain('placeholder="Not set"');
    expect(empty).not.toContain('Clear');
    const set = renderToStaticMarkup(<AgeingField stored={90} handle={handle()} />);
    expect(set).toContain('90 days in stock');
    expect(set).toContain('Clear');
    expect(ageingValue('')).toBeNull();
    expect(ageingValue(' 90 ')).toBe(90);
    expect(ageingValue('12.5')).toBe(12.5);
  });

  it('EP-13-S6 AC4: switching every channel off shows the server sentence beside the channels', () => {
    const html = renderToStaticMarkup(
      <ChannelsField stored={{ whatsapp: true, app: false, email: false }} handle={handle({ refusal: { message: SETTING_MESSAGES.oneChannelOn } })} />,
    );
    expect(html).toContain('Keep at least one way to reach you switched on.');
    expect(html).toMatch(/aria-checked="true"[^>]*><span[^>]*><\/span>WhatsApp/);
  });

  it('EP-13-S13: staff and karigar channels show their stored value; all three off shows the server sentence', async () => {
    const { fake, queries } = await cacheWith([ok(read({ staffNotifyChannels: { whatsapp: true, app: true, email: false } }, 2))]);
    const html = renderAs('Sanjay Seth', 'owner', <ShopSettings />, { queries });
    const staffRow = html.slice(html.indexOf('How staff hear'), html.indexOf('How karigars hear'));
    const karigarRow = html.slice(html.indexOf('How karigars hear'), html.indexOf('Send wishes automatically at 9 am'));
    expect(staffRow).toMatch(/aria-checked="true"[^>]*><span[^>]*><\/span>WhatsApp/);
    expect(karigarRow).toMatch(/aria-checked="false"[^>]*><span[^>]*><\/span>WhatsApp/);
    expect(karigarRow).toMatch(/aria-checked="true"[^>]*><span[^>]*><\/span>In the app/);
    fake.on('setSetting', () => fail('rule_refused', SETTING_MESSAGES.oneChannelOnOthers));
    const controller = createActionController({ def: setSettingAction, api: fake.api, queries, newKey: () => 'k-1' });
    const off = { whatsapp: false, app: false, email: false };
    expect(await controller.run({ key: 'karigarNotifyChannels', value: off, version: 2 })).toMatchObject({ ok: false, code: 'rule_refused' });
    const refused = renderToStaticMarkup(
      <ChannelsField title="How karigars hear" stored={SETTING_DEFAULTS.karigarNotifyChannels} handle={handle({ refusal: controller.getSnapshot().refusal })} />,
    );
    expect(refused).toContain('Keep at least one way to reach them switched on.');
    expect(refused).toMatch(/aria-checked="true"[^>]*><span[^>]*><\/span>In the app/);
  });

  it('EP-13-S9 AC1: switching pricing on refetches the settings and the value sockets render', async () => {
    const { fake, queries } = await cacheWith([ok(read()), ok(read({ pricingEnabled: true }, 2))]);
    expect(renderAs('Sanjay Seth', 'owner', <ValueSlot value={null} label="Value" />, { queries })).toBe('');
    expect(renderToStaticMarkup(<PricingField stored={false} handle={handle()} />)).toContain('Pricing · Off');
    fake.on('setSetting', () => ok({ ok: true }));
    const controller = createActionController({ def: setSettingAction, api: fake.api, queries, newKey: () => 'k-1' });
    expect(await controller.run({ key: 'pricingEnabled', value: true, version: 1 })).toMatchObject({ ok: true });
    expect(fake.callsOf('readSettings')).toHaveLength(2);
    const html = renderAs('Sanjay Seth', 'owner', <ValueSlot value={null} label="Value" />, { queries });
    expect(html).toContain('Value');
    expect(html).toContain('not set');
    expect(renderToStaticMarkup(<PricingField stored={true} handle={handle()} />)).toContain('Pricing · On');
  });

  it('the metal pool switch saves metalPoolEnabled, reads the settings again, and shows On', async () => {
    const { fake, queries } = await cacheWith([ok(read()), ok(read({ metalPoolEnabled: true }, 2))]);
    expect(renderToStaticMarkup(<MetalPoolField stored={false} handle={handle()} />)).toContain('Metal pool · Off');
    fake.on('setSetting', () => ok({ ok: true }));
    const controller = createActionController({ def: setSettingAction, api: fake.api, queries, newKey: () => 'k-1' });
    expect(await controller.run({ key: 'metalPoolEnabled', value: true, version: 1 })).toMatchObject({ ok: true });
    expect(fake.callsOf('setSetting')[0].input).toEqual({ key: 'metalPoolEnabled', value: true, version: 1 });
    expect(fake.callsOf('readSettings')).toHaveLength(2);
    expect(renderToStaticMarkup(<MetalPoolField stored={true} handle={handle()} />)).toContain('Metal pool · On');
  });

  it('EP-13-S9: a karigar, a session without readSettings or a pending read keep the sockets dark', async () => {
    const { queries } = await cacheWith([ok(read({ pricingEnabled: true }, 2))]);
    expect(renderAs('Lakshmi Devi', 'karigar', <ValueSlot value={null} label="Value" />, { queries })).toBe('');
    expect(renderAs('Rajesh Verma', 'staff', <ValueSlot value={null} label="Value" />, { queries, permissions: [] })).toBe('');
    expect(renderAs('Rajesh Verma', 'staff', <ValueSlot value={null} label="Value" />)).toBe('');
    expect(renderToStaticMarkup(<ValueSlot value={null} label="Value" />)).toBe('');
    expect(renderAs('Rajesh Verma', 'staff', <ValueSlot value={null} label="Value" />, { queries })).toContain('not set');
  });

  it('EP-13-S7 AC2: a staff tap on the auto-send switch shows the server refusal and the switch stays at its stored state', async () => {
    const { fake, queries } = await cacheWith([ok(read())]);
    fake.on('setSetting', () => fail('forbidden', 'Only the owner can change the shop rules.'));
    const controller = createActionController({ def: setSettingAction, api: fake.api, queries, newKey: () => 'k-1' });
    expect(await controller.run({ key: 'autoSendWishes', value: true, version: 1 })).toMatchObject({ ok: false, code: 'forbidden' });
    expect(fake.callsOf('readSettings')).toHaveLength(1);
    const html = renderToStaticMarkup(<AutoSendWishesView on={false} handle={handle({ refusal: controller.getSnapshot().refusal })} />);
    expect(html).toContain('Only the owner can change the shop rules.');
    expect(html).toContain('aria-checked="false"');
    const wired = renderAs('Rajesh Verma', 'staff', <AutoSendWishesSwitch />, { queries });
    expect(wired).toContain('aria-label="Send wishes automatically at 9 am"');
    expect(wired).toContain('aria-checked="false"');
  });

  it('EP-13-S4, S5, S6, S10: the decisions rules panel reads the server rules', async () => {
    expect(renderAs('Sanjay Seth', 'owner', <ShopRules />)).toContain('Loading the shop rules…');
    const { queries } = await cacheWith([ok(read({ lateLeadAudience: 'owner_only', requireEditToken: false }, 3))]);
    const html = renderAs('Sanjay Seth', 'owner', <ShopRules />, { queries });
    expect(html).toMatch(/role="radio" aria-checked="true"[^>]*>Only me/);
    expect(html).toContain('Code before a tag edit');
    expect(html).toMatch(/role="switch" aria-checked="false"[^>]*><span[^>]*><\/span>Off/);
  });
});
