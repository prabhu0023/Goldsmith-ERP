export default {
  title: 'A karigar stopped the line: read it and clear it',
  async run(s) {
    const { page } = s;
    await s.goto('/decisions');
    await s.card('Owner · use case 3', 'A karigar stopped the line', 'A karigar can stop a job; only the owner restarts it');
    await s.say('A karigar raised a problem from the bench and his job is stopped', { hold: 3500 });
    const card = page.getByText('stopped his own job').first();
    await card.scrollIntoViewIfNeeded();
    await s.say('The card quotes his words, the time he raised it and when the job is due', { hold: 3500 });
    await s.click(page.getByRole('button', { name: 'Clear it and start again' }), { after: 2500 });
    await s.say('The owner clears it and the job starts again; the card leaves the queue', { hold: 3500 });
    await s.scroll(-1000, 800);
    await s.say('The blocking list now holds only what is still waiting', { hold: 3000 });
  },
};
