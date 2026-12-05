export default {
  title: 'Leads: review the inbox and add a lead by hand',
  async run(s) {
    const { page } = s;
    await s.goto('/leads');
    await s.card('Staff · use case 3', 'Leads: review the inbox and add a lead by hand', 'Every enquiry becomes a lead with a response-time limit');
    await s.say('The lead inbox: late leads and new enquiries from WhatsApp and email', { hold: 3000 });
    for (const tab of [/^All/]) {
      await s.click(page.getByRole('tab', { name: tab }));
    }
    await s.say('Tabs switch between the lists', { hold: 2500 });
    await s.goto('/lead-create');
    await s.say('Add a lead taken at the counter');
    await s.fill(page.getByLabel('Who is it?'), 'Mrs Lakshmi Narayan');
    await s.fill(page.getByLabel('Phone', { exact: true }), '+91 90000 11122');
    await s.fill(page.getByLabel('Item', { exact: true }), 'Kasu Mala');
    await s.fill(page.getByLabel('Style', { exact: true }), 'Temple');
    await s.fill(page.getByLabel('How many'), '1');
    await s.fill(page.getByLabel(/^About, each/), '45.0000');
    await s.say('Name, phone, the item, style, count and rough weight', { hold: 2200 });
    await s.click(page.getByRole('button', { name: 'Create the lead' }), { after: 2000 });
    await s.click(page.getByRole('tab', { name: /^All/ }));
    await s.say('The new lead is in the inbox', { hold: 2500 });
    const card = page.getByRole('listitem').filter({ hasText: 'Kasu Mala' }).filter({ hasText: 'Lakshmi Narayan' });
    await s.click(card.getByRole('button', { name: 'Open' }).first(), { after: 2500 });
    await s.say('Open it to see the lines, who took it and the clock', { hold: 3000 });
  },
};
