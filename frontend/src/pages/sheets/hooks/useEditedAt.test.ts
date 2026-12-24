import { describe, expect, it } from 'vitest';
import { formatEditedAt } from './useEditedAt';

const now = new Date(2026, 11, 24, 9, 0, 30);
const format = (then: Date, locale = 'en') =>
  formatEditedAt(then.toISOString(), now.getTime(), locale);

describe('formatEditedAt', () => {
  it.each([
    ['a few seconds ago', new Date(2026, 11, 24, 9, 0, 10), 'now'],
    ['ahead of a slow browser clock', new Date(2026, 11, 24, 9, 5), 'now'],
    ['minutes ago', new Date(2026, 11, 24, 8, 55), '5 min. ago'],
    ['less than a day ago', new Date(2026, 11, 23, 22, 0), '11 hr. ago'],
    ['on the previous calendar day', new Date(2026, 11, 23, 8, 0), 'yesterday'],
    ['47 hours ago, two calendar days back', new Date(2026, 11, 22, 10, 0), '2 days ago'],
    ['long ago', new Date(2026, 9, 1), 'Oct 1, 2026'],
  ])('describes a change made %s', (_case, then, text) => {
    expect(format(then)).toBe(text);
  });

  it('uses the language of the interface', () => {
    expect(format(new Date(2026, 11, 24, 8, 55), 'uk')).toBe('5 хв тому');
  });
});
