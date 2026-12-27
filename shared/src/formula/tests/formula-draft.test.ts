import { describe, expect, it } from 'vitest';
import type { Locale } from '../../contracts/user.js';
import { readFormulaDraft } from '../formula-draft.js';

const CARET = '|';

function draftAt(marked: string, locale: Locale = 'uk') {
  const caret = marked.indexOf(CARET);
  return readFormulaDraft(marked.replace(CARET, ''), caret, locale);
}

function referencesIn(typed: string) {
  const { references } = readFormulaDraft(typed, typed.length, 'uk');
  return references.map(({ start, end }) => typed.slice(start, end));
}

describe('a formula that is still being typed', () => {
  it.each([
    ['=SUM(A1;$B$2:c3', ['A1', '$B$2:c3']],
    ['=1,5*A1;B2', ['A1', 'B2']],
    ['="A1;B2"&A3', ['A3']],
    ['=A3&"A1;B2', ['A3']],
    ['=A3&"it is ""A1;B2', ['A3']],
    ['=A1:', ['A1']],
    ['=A1 : B2+', ['A1 : B2']],
    ['=LOG10(A1)+AA1+A100001', ['A1']],
    ['=A1 ? #FOO! 1e999 @ B2', ['A1', 'B2']],
    ['A1+B2', []],
  ])('finds the references of %s', (typed, expected) => {
    expect(referencesIn(typed)).toEqual(expected);
  });

  it('puts the corners of a range in order', () => {
    expect(draftAt('=B3:A1|').references).toEqual([
      { start: 1, end: 6, range: { from: { row: 0, column: 0 }, to: { row: 2, column: 1 } } },
    ]);
  });

  it.each(['=|', '= |', '=SUM(|', '=SUM(A1; |)', '=A1+|', '=A1>=|', '=1,5;|', '=|+A1'])(
    'lets a click insert a reference at %s',
    (marked) => {
      expect(draftAt(marked).canInsertReference).toBe(true);
    },
  );

  it.each(['|=', '=A1|', '=A|1', '=SUM(A1)|', '=SUM|', '="a;|', '=1,|', '=|A1', '=+|(A1)', '+|'])(
    'does not let a click insert a reference at %s',
    (marked) => {
      expect(draftAt(marked).canInsertReference).toBe(false);
    },
  );

  it.each([
    ['=sum(|', { name: 'SUM', argumentIndex: 0 }],
    ['=IF(A1>0,5;"a;b";|', { name: 'IF', argumentIndex: 2 }],
    ['=IF(SUM(1;2);|', { name: 'IF', argumentIndex: 1 }],
    ['=IF(1;SUM(1;2|);3)', { name: 'SUM', argumentIndex: 1 }],
    ['=ROUND((1+|', { name: 'ROUND', argumentIndex: 0 }],
    ['=ROUND(1;"a|', { name: 'ROUND', argumentIndex: 1 }],
    ['=SUM(1)|', null],
    ['=SUM|(1)', null],
    ['=(1+|', null],
  ])('knows the function and the argument at %s', (marked, call) => {
    expect(draftAt(marked).call).toEqual(call);
  });

  it('separates arguments and decimals by the rules of the language', () => {
    expect(draftAt('=SUM(1,5|', 'uk').call?.argumentIndex).toBe(0);
    expect(draftAt('=SUM(1,5|', 'en').call?.argumentIndex).toBe(1);
    expect(draftAt('=SUM(1,|', 'en').canInsertReference).toBe(true);
    expect(draftAt('=SUM(1;|', 'en').canInsertReference).toBe(false);
  });

  it.each([
    ['=1+su|', { start: 3, text: 'su' }],
    ['=s|um', null],
    ['=SU|(1)', null],
    ['="su|', null],
  ])('knows the name being typed at %s', (marked, typedName) => {
    expect(draftAt(marked).typedName).toEqual(typedName);
  });
});
