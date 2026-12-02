import { describe, expect, it } from 'vitest';
import { createScreenStart } from './screen-start';
describe('screen-load start (EP-37-S8)', () => {
  const now = () => 4200;
  it('a session restored on page load: the first screen counts from page load, a later sign-in from its own mount', () => {
    const s = createScreenStart();
    expect(s.firstScreen(now)).toBe(0);
    // Signed out and in again in the same page.
    s.passPageLoad();
    expect(s.firstScreen(now)).toBe(4200);
  });
  it('an interactive sign-in: the first screen counts from its mount, not from page load', () => {
    const s = createScreenStart();
    s.passPageLoad();
    expect(s.firstScreen(now)).toBe(4200);
  });
  it('a second signed-in mount in the same page never reuses the page-load start', () => {
    const s = createScreenStart();
    s.firstScreen(now);
    expect(s.firstScreen(now)).toBe(4200);
  });
});
