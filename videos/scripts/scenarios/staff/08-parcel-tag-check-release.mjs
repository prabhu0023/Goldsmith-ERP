const pick = async (s, select, re) => {
  const value = await select.locator('option').filter({ hasText: re }).first().getAttribute('value');
  await s.select(select, value);
};
export default {
  title: 'Parcels in: weigh, tag, check and release to the showcase',
  async run(s) {
    const { page } = s;
    await s.goto('/parcel-arrival');
    await s.card('Staff · use case 8', 'Parcels in: weigh, tag, check and release', 'A karigar returns finished pieces; staff prove the weights add up before they go on sale');
    await s.say('A parcel arrives: choose the karigar and the order reference');
    await s.select(page.getByLabel('Which karigar?'), { label: 'Mahesh Soni · KG-02' });
    await s.fill(page.getByLabel('Order reference (if there is one)'), 'PO-DEMO-0001');
    await s.say('Weigh everything on the scale together, then the stones alone');
    await s.fill(page.getByLabel('Everything on the scale together'), '30.0000');
    await s.fill(page.getByLabel(/^Of that, the stones/), '3.0000');
    await s.say('List the kinds of item in the parcel');
    await s.select(page.getByLabel('Kind of item'), { label: 'Kundan Choker' });
    await s.fill(page.getByLabel('How many'), '1');
    await s.click(page.getByRole('button', { name: 'Add another kind of item' }));
    await s.select(page.getByLabel('Another kind'), { label: 'Meenakari Pendant' });
    await s.fill(page.getByLabel('How many').nth(1), '1');
    await s.click(page.getByRole('button', { name: 'Start tagging · 0 of 2' }), { after: 1500 });
    await page.getByRole('heading', { name: 'Tag item 1 of 2' }).waitFor();
    await s.say('Tag each piece: its kind, weight on the scale and its stones');
    await pick(s, page.getByLabel('Kind of item'), /^Kundan Choker/);
    await s.fill(page.getByLabel('On the scale now'), '20.0000');
    await s.fill(page.getByLabel(/^Stones, kemp, lac/), '2.0000');
    await s.click(page.getByRole('button', { name: /^Save tag · go to item 2/ }), { after: 1500 });
    await page.getByRole('heading', { name: 'Tag item 2 of 2' }).waitFor();
    await pick(s, page.getByLabel('Kind of item'), /^Meenakari Pendant/);
    await s.fill(page.getByLabel('On the scale now'), '10.0000');
    await s.fill(page.getByLabel(/^Stones, kemp, lac/), '1.0000');
    await s.click(page.getByRole('button', { name: /^Save tag · go to match/ }), { after: 1800 });
    await page.getByRole('heading', { name: /^BATCH-/ }).waitFor();
    await s.say('All pieces are tagged. Now check each piece before release');
    await s.click(page.getByRole('button', { name: 'Start checking' }), { after: 1500 });
    await s.say('Piece 1: re-weigh, read the hallmark, look at the stones');
    await s.fill(page.getByLabel('You re-weigh'), '20.0000');
    await s.check(page.getByLabel(/I read the hallmark/));
    await s.check(page.getByLabel(/I looked at the stones/));
    await s.click(page.getByRole('button', { name: /^Checked — on to piece 2/ }), { after: 1200 });
    await s.say('Piece 2: the same three checks');
    await s.fill(page.getByLabel('You re-weigh'), '10.0000');
    await s.check(page.getByLabel(/I read the hallmark/));
    await s.check(page.getByLabel(/I looked at the stones/));
    await s.click(page.getByRole('button', { name: 'Checked', exact: true }), { after: 1500 });
    await page.getByText('Everything matches').waitFor();
    await s.say('The tagged weights equal the parcel weight to the last digit', { hold: 3000 });
    await s.click(page.getByRole('button', { name: /^Release / }), { after: 800 });
    await page.getByText(/Released by Rajesh Verma/).waitFor();
    await s.say('Released: the pieces are now in the showcase', { hold: 3500 });
  },
};
