/**
 * Sender identities (EP-12-S1 AC5): each configured number exists as a row with display name,
 * phone and provider account reference after start, a restart refreshes rather than duplicates,
 * and resolving picks the named sender, the default, or refuses an unknown name.
 */
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { loadShopContext } from '../../src/db/shop-context.js';
import { resolveSender, syncSenderIdentities } from '../../src/whatsapp/sender-identities.js';
import { describeDb, newShop, testPool } from '../db/db-test-helpers.js';
import { SENDERS } from './whatsapp-test-helpers.js';
describeDb('EP-12-S1 AC5 sender identities', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(2);
  });
  afterAll(async () => {
    await pool.end();
  });
  const rowsOf = async (shopId: string) =>
    (
      await pool.query(
        'select display_name, phone_e164, provider_account_ref from whatsapp_sender_identities where shop_id = $1 order by provider_account_ref',
        [shopId],
      )
    ).rows;
  it('each configured sender exists as a row; a restart refreshes the same rows', async () => {
    const shop = await loadShopContext(pool, (await newShop(pool, 'Sender shop')).shopId);
    await syncSenderIdentities(pool, shop, SENDERS);
    expect(await rowsOf(shop.shopId)).toEqual([
      { display_name: 'JGD Main', phone_e164: '+919800000001', provider_account_ref: 'pn-1001' },
      { display_name: 'JGD Desk', phone_e164: '+919800000002', provider_account_ref: 'pn-1002' },
    ]);
    await syncSenderIdentities(pool, shop, [{ ...SENDERS[1], displayName: 'JGD Counter', phoneE164: '+919800000009' }]);
    expect(await rowsOf(shop.shopId)).toEqual([
      { display_name: 'JGD Main', phone_e164: '+919800000001', provider_account_ref: 'pn-1001' },
      { display_name: 'JGD Counter', phone_e164: '+919800000009', provider_account_ref: 'pn-1002' },
    ]);
  });
  it('resolves the named sender, the default, and refuses an unknown name', async () => {
    const shop = await loadShopContext(pool, (await newShop(pool, 'Resolve shop')).shopId);
    expect(await resolveSender(pool, shop, {})).toEqual({ refused: 'No WhatsApp sender is set up, so this message was not sent.' });
    await syncSenderIdentities(pool, shop, SENDERS);
    expect(await resolveSender(pool, shop, { displayName: 'JGD Desk' })).toMatchObject({ providerAccountRef: 'pn-1002' });
    expect(await resolveSender(pool, shop, { defaultRef: 'pn-1002' })).toMatchObject({ displayName: 'JGD Desk' });
    expect(await resolveSender(pool, shop, {})).toMatchObject({ providerAccountRef: 'pn-1001' });
    expect(await resolveSender(pool, shop, { displayName: 'Unknown desk', defaultRef: 'pn-1001' })).toEqual({
      refused: 'The WhatsApp sender Unknown desk is not set up.',
    });
  });
});
