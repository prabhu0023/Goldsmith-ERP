export default {
  title: 'Scales and the one match rule',
  async run(s) {
    const { page } = s;
    await s.goto('/scales');
    await s.card('Owner · use case 9', 'Scales and the one match rule', 'A parcel matches when the gap is no bigger than the scales could cause');
    await s.say('One rule for every parcel. It has no settings; it is worked out from the scales used', { hold: 4500 });
    await s.say('The scales in the shop, each with its smallest step', { hold: 3000 });
    await s.click(page.getByRole('button', { name: 'Add a scale' }), { after: 1500 });
    await s.say('Add a scale: its name, smallest step and heaviest load');
    await s.fill(page.getByLabel('Scale name'), 'Counter scale');
    await s.fill(page.getByLabel('Smallest step (g)'), '0.001');
    await s.fill(page.getByLabel('Heaviest load (g)'), '3000');
    await s.click(page.getByRole('button', { name: 'Add this scale' }), { after: 2500 });
    await s.say('The new scale is offered to staff when they weigh; every weighing remembers which scale it used', { hold: 4000 });
    await s.scroll(300, 1000);
    await s.say('A scale used by an open parcel cannot be retired until that parcel is released', { hold: 3500 });
  },
};
