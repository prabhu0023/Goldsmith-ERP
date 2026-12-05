export default {
  title: 'Make it: send an order copy to a karigar',
  async run(s) {
    const { page } = s;
    await s.goto('/lead-create');
    await s.card('Staff · use case 5', 'Make it: send an order copy to a karigar', 'When the piece does not exist, a goldsmith makes it and gold is issued');
    await s.say('A customer asks for a piece the shop does not have');
    await s.fill(page.getByLabel('Who is it?'), 'Mrs Revathi Iyer');
    await s.fill(page.getByLabel('Phone', { exact: true }), '+91 90000 55566');
    await s.fill(page.getByLabel('Item', { exact: true }), 'Temple Haram');
    await s.fill(page.getByLabel('Style', { exact: true }), 'Chettinad');
    await s.fill(page.getByLabel('How many'), '1');
    await s.fill(page.getByLabel(/^About, each/), '80.0000');
    await s.click(page.getByRole('button', { name: 'Create the lead' }), { after: 1500 });
    await s.click(page.getByRole('tab', { name: /^All/ }));
    const card = page.getByRole('listitem').filter({ hasText: 'Temple Haram' }).filter({ hasText: 'Revathi Iyer' });
    await s.click(card.getByRole('button', { name: 'Open' }).first(), { after: 1200 });
    await s.click(page.getByRole('button', { name: 'Convert this lead' }), { after: 1500 });
    await s.say('Route the line to a karigar: Make it');
    await s.click(page.getByRole('button', { name: /^Make it/ }), { after: 2000 });
    await s.say('The order copy: purity, gold inside the piece and the allowed difference');
    await s.select(page.getByLabel('Purity'), { index: 1 });
    await s.fill(page.getByLabel('Gold inside it, after stones (g)'), '70.0000');
    await s.fill(page.getByLabel('Allowed to be off by (g)'), '0.5000');
    await s.say('Choose who makes it, the due date and the pure gold issued');
    await s.select(page.getByLabel('Who makes it'), { label: 'Lakshmi Devi · KG-01' });
    const due = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + 10 * 86400000));
    await s.fillDate(page.getByLabel('Due date'), due);
    await s.fill(page.getByLabel(/^Pure gold issued/), '75.0000');
    await s.click(page.getByRole('button', { name: 'Send the order copy' }), { after: 800 });
    await page.getByText(/Order copy sent\. MO-/).waitFor();
    await s.say('The order copy is sent and the job is on the karigar', { hold: 3500 });
  },
};
