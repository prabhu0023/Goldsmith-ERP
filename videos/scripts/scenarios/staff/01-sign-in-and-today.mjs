export default {
  title: 'Sign in and read the Today screen',
  freshLogin: true,
  async run(s, { user }) {
    const { page } = s;
    await s.goto('/');
    await s.card('Staff · use case 1', 'Sign in and read the Today screen', 'Staff open the app and see what needs doing next');
    await s.say('Staff sign in with their phone number and password');
    await s.fill(page.getByLabel('Phone number'), user.phone);
    await s.fill(page.getByLabel('Password'), 'wrong-password');
    await s.click(page.getByRole('button', { name: 'Sign in' }), { after: 1500 });
    await s.say('A wrong password is refused with one plain sentence', { hold: 2500 });
    await s.fill(page.getByLabel('Password'), user.password);
    await s.click(page.getByRole('button', { name: 'Sign in' }), { after: 2500 });
    await s.say('Today lists what needs attention, late leads first');
    await s.say('Each card has a button to the screen that fixes it', { hold: 2500 });
    await s.scroll(600, 1500);
    await s.say('Start tiles and the showcase figures sit below the cards', { hold: 2500 });
    await page.mouse.wheel(0, -1200);
    await s.hold(800);
    await s.say('Piece search finds a tag, a HUID or part of a name');
    await s.fill(page.getByPlaceholder('Search tag, HUID or name'), 'TAG-7702');
    await s.click(page.getByRole('button', { name: 'Find it' }), { after: 2500 });
    await s.say('One piece with its gross, stone and pure-gold weights', { hold: 3000 });
  },
};
