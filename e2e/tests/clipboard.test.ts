import { expect } from '@playwright/test';
import { test } from '../support/shared-sheet.ts';

test('a copied block pastes with shifted formulas for both users', async ({ sharedSheet }) => {
  const { olena, taras } = sharedSheet;
  await olena.enter('A1', '1,5');
  await olena.enter('B1', '=A1*2');
  await olena.sees('B1', '3');

  await olena.pointAt('A1');
  await olena.press('Shift+ArrowRight');
  await olena.press('Control+c');
  await olena.pointAt('A3');
  await olena.press('Control+v');

  await taras.sees('A3', '1,5');
  await taras.sees('B3', '3');
  await olena.enter('A3', '10');
  await taras.sees('B3', '20');
});

test('cut and paste moves a cell and the formulas that use it', async ({ sharedSheet }) => {
  const { olena, taras } = sharedSheet;
  await olena.enter('A1', '7');
  await olena.enter('B1', '=A1+1');
  await taras.sees('B1', '8');

  await olena.pointAt('A1');
  await olena.press('Control+x');
  await olena.pointAt('C5');
  await olena.press('Control+v');

  await taras.sees('C5', '7');
  await taras.sees('A1', '');
  await taras.sees('B1', '8');
  await taras.enter('C5', '70');
  await olena.sees('B1', '71');
});

test('a move changes nothing when the target was changed meanwhile', async ({ sharedSheet }) => {
  const { olena, taras } = sharedSheet;
  await olena.enter('A1', '7');
  await olena.enter('B1', '=A1+1');
  await taras.sees('B1', '8');

  await olena.pointAt('A1');
  await olena.press('Control+x');
  await olena.goOffline();
  await olena.pointAt('C5');
  await olena.press('Control+v');
  await taras.enter('C5', 'Тарасове');
  await olena.goOnline();

  await expect(olena.notice(/Комірки не переміщено: Taras/)).toBeVisible({ timeout: 15_000 });
  await olena.sees('A1', '7');
  await olena.sees('C5', 'Тарасове');
  await olena.sees('B1', '8');
  await taras.sees('A1', '7');
});
