export default {
  title: 'Karigar jobs: follow the goldsmiths\u2019 work',
  async run(s) {
    const { page } = s;
    await s.goto('/job-tracker');
    await s.card('Staff · use case 10', 'Karigar jobs: follow the goldsmiths\u2019 work', 'Every order copy becomes a job; staff see its stage and due date');
    await s.say('Every job with its karigar, due date and the gold issued', { hold: 3500 });
    await s.scroll(500, 1800);
    await s.say('Overdue and stopped jobs stand out', { hold: 2500 });
    await page.mouse.wheel(0, -1000);
    await s.hold(600);
    const first = page.getByRole('listitem').filter({ hasText: /MO-\d{4}-\d+/ }).first();
    await s.moveTo(first);
    await s.say('Each row shows the order code and who is making it', { hold: 3000 });
  },
};
