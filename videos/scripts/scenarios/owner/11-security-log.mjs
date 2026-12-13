export default {
  title: 'Security log: everything that changed the books',
  async run(s) {
    const { page } = s;
    await s.goto('/security');
    await s.card('Owner · use case 11', 'Security log', 'Everything that changed the books and who did it. Entries are never edited or removed');
    await s.say('Newest first: what happened, who did it and which record', { hold: 3500 });
    await s.click(page.getByRole('button', { name: 'Tag edits', exact: true }), { after: 2000 });
    await s.say('Filter by kind: tag edits, with the request just refused and applied', { hold: 3500 });
    await s.click(page.getByRole('button', { name: 'Parcels and losses', exact: true }), { after: 2000 });
    await s.say('Parcels and losses: the parcel sent back to its karigar', { hold: 3500 });
    await s.click(page.getByRole('button', { name: 'Rules', exact: true }), { after: 2000 });
    await s.say('Rules: every shop-setting change with its before and after', { hold: 3500 });
    await s.click(page.getByRole('button', { name: 'Everything', exact: true }), { after: 1500 });
    await s.fill(page.getByLabel('Tag, batch or record'), 'TAG-9012');
    await s.click(page.getByRole('button', { name: 'Find', exact: true }), { after: 2000 });
    await s.say('Search by tag, batch or record to follow one piece: only that tag\'s entries remain', { hold: 3500 });
    await s.fill(page.getByLabel('Tag, batch or record'), '');
    await s.click(page.getByRole('button', { name: 'Find', exact: true }), { after: 1500 });
    await s.say('Open any entry to see before and after, the reason, and whether a token was used', { hold: 2500 });
    await s.click(page.locator('main li button').first(), { after: 2500 });
    await s.say('The entry opens in a drawer', { hold: 3500 });
  },
};
