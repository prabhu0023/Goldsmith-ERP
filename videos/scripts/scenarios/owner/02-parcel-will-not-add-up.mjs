export default {
  title: 'A parcel that will not add up: only the owner can clear it',
  async run(s) {
    const { page } = s;
    await s.goto('/decisions');
    await s.card('Owner · use case 2', 'A parcel that will not add up', 'Staff cannot release a parcel with a gold gap; the owner chooses one of three ways out');
    await s.say('The top card: a parcel is 138 mg short and its pieces are frozen', { hold: 3000 });
    await s.click(page.getByRole('button', { name: 'Open it' }).first(), { after: 2000 });
    await page.getByRole('heading', { name: /will not add up/ }).waitFor();
    await s.say('Parcel said versus the tags: gross, stones and pure gold', { hold: 3500 });
    await s.say('The gap is compared with what the scales alone could explain, and with this karigar\'s last parcels', { hold: 4000 });
    await s.say('Three ways out: send it back, have staff re-check one tag, or accept the loss with a reason', { hold: 4500 });
    await s.select(page.getByLabel('Tag to redo'), { index: 1 }, { after: 1200 });
    await s.say('A re-check points at one tag, often a single figure typed wrong', { hold: 3000 });
    await s.click(page.getByRole('button', { name: 'Send it back' }), { after: 2500 });
    await s.say('The parcel goes back to the karigar and stays off the floor', { hold: 3500 });
  },
};
