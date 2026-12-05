export default {
  title: 'Stock-out: record a sale',
  async run(s) {
    const { page } = s;
    await s.goto('/stock-out');
    await s.card('Staff · use case 7', 'Stock-out: record a sale', 'A piece leaves the showcase; staff record who sold it and the bill reference');
    await s.say('Scan or type the tag of the piece that is leaving');
    await s.fill(page.getByLabel('Scan another tag'), 'TAG-9012');
    await s.click(page.getByRole('button', { name: 'Add it' }), { after: 1500 });
    await s.say('The piece joins the list with its pure gold', { hold: 2500 });
    await s.say('Seller, reference number and tax invoice number from the billing book');
    await s.fill(page.getByLabel('Reference number'), 'REF-2026-1190');
    await s.fill(page.getByLabel(/^Tax invoice number/), 'INV-2026-0860');
    await s.say('This locks the piece for good: weights freeze after the sale', { hold: 2500 });
    await s.click(page.getByRole('button', { name: 'Take them out of stock' }), { after: 800 });
    await page.getByText(/^Done\. 1 piece/).waitFor();
    await s.say('Done: the sale is recorded and listed under recently recorded', { hold: 3500 });
  },
};
