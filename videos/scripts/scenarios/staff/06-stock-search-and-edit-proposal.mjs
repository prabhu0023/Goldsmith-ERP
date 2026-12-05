export default {
  title: 'Showroom stock: search a piece and propose a tag change',
  async run(s) {
    const { page } = s;
    await s.goto('/stock');
    await s.card('Staff · use case 6', 'Showroom stock: search a piece and propose a tag change', 'Staff cannot edit a tag alone: the owner must agree');
    await s.say('Every piece in the showroom, with weights and state', { hold: 2500 });
    await s.click(page.getByText(/^Billed · /));
    await s.say('Filter by state: billed pieces', { hold: 2000 });
    await s.click(page.getByText(/^Can sell · /));
    await s.fill(page.getByLabel('Search tag, HUID, name or collection'), 'TAG-9040');
    await s.say('Search by tag, HUID, name or collection');
    await s.click(page.getByRole('button', { name: /TAG-9040/ }), { after: 1500 });
    await s.say('The piece drawer: pure gold, facts, weight breakdown and history', { hold: 3000 });
    await s.click(page.getByRole('button', { name: 'Edit tag' }), { after: 1500 });
    await s.say('Propose a new stone weight and give the reason');
    await s.fill(page.getByLabel('To', { exact: true }), '13.8600');
    await s.fill(page.getByLabel(/^Why\?/), 'Re-weighed on the calibrated balance this morning, reads 40 mg lighter than the tag.');
    await s.click(page.getByRole('button', { name: 'Send to the owner' }), { after: 1000 });
    await page.getByRole('heading', { name: 'Sent to the owner' }).waitFor();
    await s.say('Sent to the owner, who approves it with a WhatsApp code', { hold: 3500 });
  },
};
