/** The seeded fixture people (docs/setup/database.md, packages/web/src/data/seed.ts). Made-up data only. */
export const FIXTURE_USERS = {
  owner: { name: 'Sanjay Seth', phone: '98410 33333' },
  rajesh: { name: 'Rajesh Verma', phone: '98410 11111' },
  deepak: { name: 'Deepak Rao', phone: '98410 22222' },
  lakshmi: { name: 'Lakshmi Devi', phone: '98400 10101' },
} as const;
export type FixtureUser = (typeof FIXTURE_USERS)[keyof typeof FIXTURE_USERS];
