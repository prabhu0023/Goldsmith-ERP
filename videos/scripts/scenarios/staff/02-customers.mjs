export default {
  title: 'Customers: find, add and avoid duplicates',
  async run(s) {
    const { page } = s;
    await s.goto('/customers');
    await s.card('Staff · use case 2', 'Customers: find, add and avoid duplicates', 'The shop keeps one record per person, with consent to be messaged');
    await s.say('The customer list, with a search box and group filters', { hold: 2500 });
    await s.click(page.getByRole('button', { name: 'Wholesale', exact: true }));
    await s.say('Filter by group: wholesale customers only', { hold: 2200 });
    await s.click(page.getByRole('button', { name: 'All', exact: true }));
    await s.fill(page.getByLabel('Search customers'), 'anita');
    await s.say('Search by name, phone or city: nobody called Anita yet', { hold: 2200 });
    await s.goto('/customer-new');
    await s.say('Add a customer: name, phone, city and address');
    await s.fill(page.getByLabel('Name', { exact: true }), 'Anita Desai');
    await s.fill(page.getByLabel(/^Phone/), '98765 01234');
    await s.fill(page.getByLabel('City', { exact: true }), 'Chennai');
    await s.fill(page.getByLabel(/^Address/), '12 Usman Road, T Nagar');
    await s.click(page.getByRole('radio', { name: 'VIP Bridal' }));
    await s.say('Pick a group, and add birthday and anniversary for wishes');
    await s.select(page.getByLabel('Anniversary day'), { index: 14 });
    await s.select(page.getByLabel('Anniversary month'), { index: 2 });
    await s.check(page.getByLabel(/said yes to wishes/));
    await s.say('Tick consent only when the customer has said yes', { hold: 2200 });
    await s.click(page.getByRole('button', { name: 'Add this customer' }), { after: 2500 });
    await s.say('The customer is saved and can be found by name, phone or city', { hold: 2500 });
    await s.goto('/customer-new');
    await s.say('Adding the same phone number again, written differently');
    await s.fill(page.getByLabel('Name', { exact: true }), 'Anita Duplicate');
    await s.fill(page.getByLabel(/^Phone/), '+91 98765-01234');
    await s.fill(page.getByLabel('City', { exact: true }), 'Chennai');
    await s.click(page.getByRole('radio', { name: 'VIP Bridal' }));
    await s.click(page.getByRole('button', { name: 'Add this customer' }), { after: 800 });
    await s.say('The duplicate is refused and points to the existing record', { hold: 3500 });
  },
};
