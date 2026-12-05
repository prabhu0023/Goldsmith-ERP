export default {
  title: 'Outreach: wishes, broadcast and catalogue',
  async run(s) {
    const { page } = s;
    await s.goto('/wishes');
    await s.card('Staff · use case 11', 'Outreach: wishes, broadcast and catalogue', 'Reach customers who have said yes to messages');
    await s.say('Wishes: today\u2019s birthdays and anniversaries to greet', { hold: 3500 });
    await s.scroll(500, 1500);
    await s.goto('/broadcast');
    await s.say('Broadcast: choose an audience and an approved message', { hold: 3500 });
    await s.scroll(500, 1500);
    await s.goto('/catalogue');
    await s.say('Catalogue: share in-stock pieces by link', { hold: 3500 });
    await s.scroll(500, 1500);
  },
};
