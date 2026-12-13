export default {
  title: 'Shop settings: the rules behind the alerts',
  async run(s) {
    const { page } = s;
    await s.goto('/shop-settings');
    await s.card('Owner · use case 10', 'Shop settings: the rules behind the alerts', 'The server checks every change and keeps it in the history');
    await s.say('Shop, location and when the rules were last changed', { hold: 3000 });
    await s.fill(page.getByLabel('Hours before a lead is late'), '6');
    await s.click(page.getByRole('button', { name: 'Set', exact: true }).first(), { after: 2000 });
    await s.say('A lead is now late after 6 clock hours instead of 8', { hold: 3000 });
    await s.click(page.getByText('Only me', { exact: true }), { after: 1800 });
    await s.say('Choose who hears about a late lead: staff first, or only the owner', { hold: 3000 });
    await s.click(page.getByRole('switch', { name: 'Email' }).first(), { after: 1800 });
    await s.say('Choose how alerts reach the owner: WhatsApp, in the app, email', { hold: 3000 });
    await s.click(page.getByRole('switch', { name: 'Off' }).first(), { after: 1800 });
    await s.say('The code before a tag edit is switched back on', { hold: 3000 });
    await s.scroll(700, 1500);
    await s.say('Notices for staff and karigars, automatic wishes at 9 am and the stock age limit', { hold: 4000 });
    await s.scroll(-1000, 600);
    await s.click(page.getByRole('link', { name: 'See the change history' }).or(page.getByRole('button', { name: 'See the change history' })), { after: 2500 });
    await s.say('The change history lists what changed, who changed it and when', { hold: 3500 });
  },
};
