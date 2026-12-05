export default {
  title: 'Stop the line when something is wrong',
  async run(s) {
    const { page } = s;
    await s.goto('/parcels');
    await s.card('Staff · use case 9', 'Stop the line when something is wrong', 'Any staff member can freeze a parcel; only the owner can restart it');
    await s.say('The parcels list shows every parcel and where it is', { hold: 3000 });
    await s.click(page.getByRole('listitem').filter({ hasText: 'BATCH-2026-046' }).getByRole('button'), { after: 2000 });
    await s.say('Open a parcel that looks wrong', { hold: 2000 });
    await s.click(page.getByRole('button', { name: 'Stop the line' }), { after: 1200 });
    await s.say('Say what is wrong in a sentence');
    await s.fill(page.getByLabel('What is wrong?'), 'Two kemp stones are loose on the Kasu Mala.');
    await s.click(page.getByRole('button', { name: 'Tell the owner' }), { after: 800 });
    await page.getByText('Stopped: Two kemp stones are loose on the Kasu Mala.').waitFor();
    await s.say('The parcel is stopped and the owner is told', { hold: 3500 });
  },
};
