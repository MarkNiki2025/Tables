import { describe, expect, it } from 'vitest';
import { toCanonicalContent, toLocalContent } from '../locales.js';
import { parseFormula } from '../parse-formula.js';

describe('content typed in Ukrainian', () => {
  it.each([
    ['=SUM(1,5;A2)', '=SUM(1.5,A2)'],
    ['=ROUND(12,345; 2)', '=ROUND(12.345, 2)'],
    ['=IF(A1>0,5;"так; 1,5";"ні")', '=IF(A1>0.5,"так; 1,5","ні")'],
    ['="a ""1,5;"""&1,5', '="a ""1,5;"""&1.5'],
    ['=1,5e3+$A$1', '=1.5e3+$A$1'],
    ['=IF(A1;;2)', '=IF(A1,,2)'],
    ['1,5', '1.5'],
    ['-,5', '-.5'],
    ['=A1', '=A1'],
    ['Так, 1,5 кг', 'Так, 1,5 кг'],
    ['1,2,3', '1,2,3'],
    ['', ''],
  ])('stores %s as %s and shows it back', (typed, canonical) => {
    expect(toCanonicalContent(typed, 'uk')).toBe(canonical);
    expect(toLocalContent(canonical, 'uk')).toBe(typed);
  });

  it.each([
    ['=1.5+A1', '=1.5+A1'],
    ['1.5', '1.5'],
  ])('also accepts a point in the number of %s', (typed, canonical) => {
    expect(toCanonicalContent(typed, 'uk')).toBe(canonical);
  });

  it.each([
    ['=SUM(A1,A2)', 7],
    ['=SUM(A1,5)', 7],
    ['=SUM(1,5;2,5', 12],
    ['=SUM(1,5;*2)', 9],
  ])('reports the problem of %s at its place in the typed text', (typed, position) => {
    expect(parseFormula(toCanonicalContent(typed, 'uk'))).toEqual({
      ok: false,
      problem: { code: 'FORMULA_SYNTAX', position },
    });
  });
});

describe('content typed in English', () => {
  it.each(['=SUM(1.5,A2)', '1.5', '1,5', '=SUM(1;2)'])('keeps %s', (content) => {
    expect(toCanonicalContent(content, 'en')).toBe(content);
    expect(toLocalContent(content, 'en')).toBe(content);
  });
});

it('reads a formula shown in Ukrainian back as the same formula', () => {
  const parts = ['1', '.5', '1.5', '2.', '"1,5;"', 'A1', '$B$2', 'x.1', 'SUM(', ')', ',', ' ', '+'];
  let seed = 1;
  const random = (limit: number) => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % limit;
  };

  for (let round = 0; round < 5000; round += 1) {
    const chosen = Array.from({ length: random(10) + 1 }, () => parts[random(parts.length)]);
    const canonical = `=${chosen.join('')}`;
    if (!parseFormula(canonical).ok) continue;

    expect(toCanonicalContent(toLocalContent(canonical, 'uk'), 'uk')).toBe(canonical);
  }
});
