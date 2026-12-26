import { expect } from '@playwright/test';
import { test } from '../support/shared-sheet.ts';

test('undo takes back own edit and keeps what the other user typed', async ({ sharedSheet }) => {
  const { olena, taras } = sharedSheet;
  await olena.enter('A1', '1');
  await taras.sees('A1', '1');
  await taras.enter('B1', '2');
  await olena.sees('B1', '2');

  await olena.press('Control+z');

  await taras.sees('A1', '');
  await taras.sees('B1', '2');
  await olena.sees('B1', '2');
  await olena.press('Control+y');
  await taras.sees('A1', '1');
});

test('a restored version is seen by both users', async ({ sharedSheet }) => {
  const { olena, taras } = sharedSheet;
  await olena.enter('A1', 'first');
  await taras.sees('A1', 'first');
  await olena.enter('A1', 'second');
  await taras.sees('A1', 'second');

  await olena.button('Історія змін').click();
  await olena.button('v1 Olena').click();
  await olena.sees('A1', 'first');
  await olena.button('Відновити цю версію').click();
  await olena.confirmInDialog('Відновити');

  await expect(olena.button('Назад до таблиці')).toBeHidden();
  await olena.sees('A1', 'first');
  await taras.sees('A1', 'first');
});
