export default {
  title: 'Metal pool: where all the gold is',
  async run(s) {
    const { page } = s;
    await s.goto('/metal-pool');
    await s.card('Owner · use case 6', 'Metal pool: where all the gold is', 'Gold free to issue, with karigars, in parcels, in stock and gone');
    await s.say('The balance: gold in the pool that can be issued to a karigar', { hold: 3000 });
    await s.say('Where the gold is: in the pool, with each karigar, in parcels, in stock and gone', { hold: 4000 });
    await s.scroll(450, 1500);
    await s.say('The ledger lists every movement, newest first. Entries are never edited or removed', { hold: 4000 });
    await s.fill(page.getByPlaceholder('TAG-7701').first(), 'TAG-7701');
    await s.say('Filter by piece: the scrap just approved returned its gold to the pool', { hold: 4500 });
    await s.fill(page.getByPlaceholder('TAG-7701').first(), '');
    await s.fill(page.getByPlaceholder('MO-2026-118').first(), 'MO-2026-118');
    await s.say('Or by job: the gold issued to a karigar for one order', { hold: 4000 });
  },
};
