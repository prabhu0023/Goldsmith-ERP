export default {
  title: 'Karigars: scorecard, wastage allowance and adding one',
  async run(s) {
    const { page } = s;
    await s.goto('/karigars');
    await s.card('Owner · use case 7', 'Karigars: allowance and onboarding', 'Every parcel is judged against the loss the owner allows that karigar');
    await s.say('Each karigar shows the allowed loss, gold held and open jobs', { hold: 3500 });
    await s.click(page.getByRole('button', { name: 'Open' }).nth(1), { after: 2000 });
    await s.say('The scorecard and details of one karigar open in a drawer', { hold: 3500 });
    await page.getByLabel(/Allowed loss for .* in percent/).scrollIntoViewIfNeeded();
    await s.hold(600);
    await s.say('The owner moves the allowance per karigar, from 0.6% to 1.2%', { hold: 2500 });
    await s.moveTo(page.getByLabel(/Allowed loss for .* in percent/));
    await page.getByLabel(/Allowed loss for .* in percent/).fill('1');
    await s.say('At 1.0% the example shows how many grams may be lost on a 160 g job', { hold: 3500 });
    await s.click(page.getByRole('button', { name: 'Change the allowance' }), { after: 2500 });
    await s.goto('/karigar-new');
    await s.say('Add a karigar: name, phone for the job portal, email and workshop');
    await s.fill(page.getByLabel('Name', { exact: true }), 'Ravi Shankar');
    await s.fill(page.getByLabel(/^Phone/), '+91 94431 55082');
    await s.fill(page.getByLabel(/^Email/), 'ravi.shankar@example.com');
    await s.fill(page.getByLabel('Workshop location'), 'Coimbatore');
    await s.click(page.getByText('Temple', { exact: true }));
    await s.say('Pick what they are best at, then set the wastage you allow them', { hold: 3000 });
    await s.click(page.getByRole('button', { name: 'Add this karigar' }), { after: 2500 });
    await s.say('The karigar is saved with a code and appears in the list; portal access can be given from the drawer', { hold: 3500 });
  },
};
