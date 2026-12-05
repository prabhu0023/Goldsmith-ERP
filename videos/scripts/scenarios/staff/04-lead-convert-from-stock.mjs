export default {
  title: 'Convert a lead by linking a piece already in stock',
  async run(s) {
    const { page } = s;
    await s.goto('/lead-create');
    await s.card('Staff · use case 4', 'Convert a lead by linking a piece already in stock', 'When the shop already has what the customer asked for');
    await s.say('A customer asks for a Polki Kada');
    await s.fill(page.getByLabel('Who is it?'), 'Mr Arvind Kumar');
    await s.fill(page.getByLabel('Phone', { exact: true }), '+91 90000 33344');
    await s.fill(page.getByLabel('Item', { exact: true }), 'Polki Kada');
    await s.fill(page.getByLabel('Style', { exact: true }), 'Polki');
    await s.fill(page.getByLabel('How many'), '1');
    await s.fill(page.getByLabel(/^About, each/), '64.2000');
    await s.click(page.getByRole('button', { name: 'Create the lead' }), { after: 1500 });
    await s.click(page.getByRole('tab', { name: /^All/ }));
    const card = page.getByRole('listitem').filter({ hasText: 'Polki Kada' }).filter({ hasText: 'Arvind Kumar' });
    await s.click(card.getByRole('button', { name: 'Open' }).first(), { after: 1500 });
    await s.say('Open the lead and choose to convert it');
    await s.click(page.getByRole('button', { name: 'Convert this lead' }), { after: 2000 });
    await s.say('Each line is routed: link a matching piece, or send it to make', { hold: 3000 });
    await s.click(page.getByRole('button', { name: /^Link TAG-\d+ to this line/ }).first(), { after: 1500 });
    await s.say('The piece is linked to the line', { hold: 2500 });
    await page.getByText('Every item has been routed one way or the other, so this lead is converted.').waitFor();
    await s.say('Every line is routed, so the lead is converted', { hold: 3500 });
  },
};
