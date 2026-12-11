export default {
  title: 'Decide on a scrap request',
  async run(s) {
    const { page } = s;
    await s.goto('/scrap-decision');
    await s.card('Owner · use case 4', 'Decide on a scrap request', 'Staff can ask to melt an old piece; only the owner decides');
    await s.say('Pieces staff asked to melt wait here for the owner', { hold: 3000 });
    await s.click(page.getByRole('button', { name: 'Open' }).first(), { after: 2000 });
    await s.say('The piece, its weights and the reason staff gave', { hold: 3500 });
    await s.say('Each choice is explained first: scrapping adds its pure gold to the metal pool and shows the new balance', { hold: 4500 });
    await s.click(page.getByRole('button', { name: 'Mark it scrapped' }), { after: 2500 });
    await s.say('The piece is closed and its gold is back in the metal pool', { hold: 3500 });
  },
};
