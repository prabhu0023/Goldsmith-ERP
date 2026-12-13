export default {
  title: 'Tag changes staff asked for: refuse or apply',
  async run(s) {
    const { page } = s;
    await s.goto('/edit-apply');
    await s.card('Owner · use case 5', 'Tag changes staff asked for', 'Staff cannot edit a tag. They ask, and the owner refuses or applies the change');
    await s.say('Every change staff asked for waits here, oldest first', { hold: 3500 });
    await s.click(page.getByRole('button', { name: 'Open' }).nth(1), { after: 2000 });
    await s.say('The request: which tag, the figure, and staff\'s reason', { hold: 3500 });
    await s.click(page.getByRole('button', { name: 'Yes, send me a token' }), { after: 2000 });
    await s.say('Agreeing sends a one-time code to the owner\'s own WhatsApp; applying needs that code', { hold: 4500 });
    await s.click(page.getByRole('button', { name: 'Refuse' }), { after: 2500 });
    await s.say('Refused: the tag stays as it was, and the decision is kept', { hold: 3500 });
    await s.goto('/shop-settings');
    await s.say('The code is a shop rule. The owner may switch it off', { hold: 3000 });
    await s.click(page.getByRole('switch', { name: 'On' }), { after: 2000 });
    await s.say('"Code before a tag edit" is now off', { hold: 3000 });
    await s.goto('/edit-apply');
    await s.say('Back to the queue: one request is left', { hold: 2500 });
    await s.click(page.getByRole('button', { name: 'Open' }).first(), { after: 2000 });
    await s.say('With no code rule, the owner can apply the change straight away', { hold: 3500 });
    await s.click(page.getByRole('button', { name: 'Apply the change' }), { after: 2500 });
    await s.say('Applied: the change is kept against staff\'s name with the old and new values', { hold: 4000 });
  },
};
