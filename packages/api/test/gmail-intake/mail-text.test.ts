/** Gmail lead automation: quoted-reply stripping, phone extraction and mailbox equality (design 2.18). */
import { describe, expect, it } from 'vitest';
import { extractPhone, sameMailbox, stripQuotedReply } from '../../src/gmail-intake/mail-text.js';
describe('stripQuotedReply', () => {
  it('keeps the whole text when nothing is quoted', () => {
    expect(stripQuotedReply('Need 2 bangles\r\nby Friday')).toBe('Need 2 bangles\nby Friday');
  });
  it('cuts at an "On ... wrote:" line and drops what follows', () => {
    const text = 'Yes, please send photos.\n\nOn Tue, 1 Dec 2026 at 10:42, Sri Jewels <shop@example.test> wrote:\n> Here are the designs\n> Thanks';
    expect(stripQuotedReply(text)).toBe('Yes, please send photos.');
  });
  it('cuts at an "On ... wrote:" line that the mail client wrapped over two lines', () => {
    const text = 'Thanks!\n\nOn Tue, 1 Dec 2026 at 10:42, Sri Jewels <shop@example.test>\nwrote:\n> old text';
    expect(stripQuotedReply(text)).toBe('Thanks!');
  });
  it('cuts at an Original Message line', () => {
    expect(stripQuotedReply('Price please\n\n-----Original Message-----\nFrom: shop\nold body')).toBe('Price please');
  });
  it('drops lines that start with ">" and keeps the other lines', () => {
    expect(stripQuotedReply('> quoted\nmy answer\n> more quoted')).toBe('my answer');
  });
  it('gives an empty text when everything is quoted', () => {
    expect(stripQuotedReply('> only quoted\n> lines')).toBe('');
    expect(stripQuotedReply('')).toBe('');
  });
  it('does not cut a line that only starts with "On"', () => {
    expect(stripQuotedReply('On order: 2 chains\nOn time please')).toBe('On order: 2 chains\nOn time please');
  });
});
describe('extractPhone', () => {
  it.each([
    ['call +91 98401 55504 today', '919840155504'],
    ['call 98401 55504 today', '919840155504'],
    ['9840155504', '919840155504'],
    ['phone: 91-98401-55504.', '919840155504'],
    ['+919840155504', '919840155504'],
  ])('finds the mobile number in %j', (text, phone) => {
    expect(extractPhone(text)).toBe(phone);
  });
  it('gives the first number when there are several', () => {
    expect(extractPhone('98401 55504 or 90037 44120')).toBe('919840155504');
  });
  it('gives null with no number, for a landline and for a longer digit run', () => {
    expect(extractPhone('no number here')).toBeNull();
    expect(extractPhone('office 044 2345 6789')).toBeNull();
    expect(extractPhone('order 123984015550499')).toBeNull();
    expect(extractPhone('')).toBeNull();
  });
});
describe('sameMailbox', () => {
  it('ignores case and surrounding spaces', () => {
    expect(sameMailbox('Shop@Example.test', ' shop@example.test')).toBe(true);
  });
  it('ignores dots and a +tag for gmail.com and googlemail.com', () => {
    expect(sameMailbox('sri.murugan@gmail.com', 'srimurugan@gmail.com')).toBe(true);
    expect(sameMailbox('srimurugan+leads@gmail.com', 'srimurugan@gmail.com')).toBe(true);
    expect(sameMailbox('srimurugan@googlemail.com', 'srimurugan@gmail.com')).toBe(true);
  });
  it('compares other domains exactly', () => {
    expect(sameMailbox('sri.murugan@example.test', 'srimurugan@example.test')).toBe(false);
    expect(sameMailbox('shop+a@example.test', 'shop@example.test')).toBe(false);
    expect(sameMailbox('a@gmail.com', 'b@gmail.com')).toBe(false);
  });
});
