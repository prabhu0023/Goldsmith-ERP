export default {
  title: 'Sign in and read what is waiting on you',
  freshLogin: true,
  async run(s, { user }) {
    const { page } = s;
    await s.goto('/');
    await s.card('Owner · use case 1', 'Sign in and read what is waiting on you', 'The owner lands on Decisions: only what nobody else may do');
    await s.say('The owner signs in with the phone number the shop registered');
    await s.fill(page.getByLabel('Phone number'), user.phone);
    await s.fill(page.getByLabel('Password'), user.password);
    await s.click(page.getByRole('button', { name: 'Sign in' }), { after: 3000 });
    await page.getByRole('heading', { name: /waiting on you/ }).waitFor();
    await s.say('Decisions opens first, with a count of what needs the owner', { hold: 3000 });
    await s.say('"Nothing moves until you answer": a parcel that will not weigh up, a stopped job, tag edits, a scrap request', { hold: 4000 });
    await s.scroll(600, 1500);
    await s.say('"Running late" is raised by the clock, not by a person', { hold: 3000 });
    await s.say('"Went through without you" shows what flowed on its own, with no buttons', { hold: 3500 });
    await s.scroll(700, 1500);
    await s.say('The rules behind these alerts sit at the bottom of the same screen', { hold: 3000 });
  },
};
