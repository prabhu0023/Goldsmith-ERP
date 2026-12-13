export default {
  title: 'Staff: add people and review who can sign in',
  async run(s) {
    const { page } = s;
    await s.goto('/staff-directory');
    await s.card('Owner · use case 8', 'Staff: add people and review access', 'Only the owner adds people or changes a role');
    await s.say('Everyone who can sign in: role, status, and actions per person', { hold: 3500 });
    await s.scroll(650, 1500);
    await s.say('The access review lists who last signed in, with a Deactivate button for anyone who should not', { hold: 4500 });
    await s.scroll(-1000, 600);
    await s.goto('/staff-new');
    await s.say('Add a staff member: name, phone and email');
    await s.fill(page.getByLabel('Name', { exact: true }), 'Meena Iyer');
    await s.fill(page.getByLabel(/^Phone/), '+91 90030 71145');
    await s.fill(page.getByLabel(/^Email/), 'meena.iyer@example.com');
    await s.click(page.getByRole('radio', { name: /Karigar/ }));
    await s.say('The role decides what they land on and what they may do', { hold: 3000 });
    await s.click(page.getByRole('radio', { name: /Staff/ }));
    await s.say('For Staff the screen lists what Meena can and cannot do; there are no boxes to tick', { hold: 4000 });
    await s.click(page.getByRole('button', { name: 'Add this staff member' }), { after: 2500 });
    await s.say('She appears in the directory, awaiting activation by email', { hold: 3500 });
  },
};
