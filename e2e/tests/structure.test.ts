import { expect } from '@playwright/test';
import { test } from '../support/shared-sheet.ts';

test('a row inserted by keyboard above another person typing moves their text down', async ({
  sharedSheet,
}) => {
  const { olena, taras } = sharedSheet;
  await olena.enter('A2', 'second');
  await taras.sees('A2', 'second');
  await taras.startTyping('A3', 'typed');

  await olena.pointAt('A2');
  await olena.press('Shift+F10');
  await expect(olena.menuItem('Вставити 1 рядок вище')).toBeFocused();
  await olena.press('Enter');
  await olena.sees('A3', 'second');
  await taras.sees('A3', 'second');
  await expect(taras.cellEditor('A4')).toBeFocused();
  await expect(taras.cellEditor('A4')).toHaveValue('typed');
  await taras.press('Enter');

  await olena.sees('A4', 'typed');
  await taras.sees('A4', 'typed');
  await olena.sees('A2', '');
});

test('a row deleted while another person edits it shows them their text', async ({
  sharedSheet,
}) => {
  const { olena, taras } = sharedSheet;
  await olena.enter('A4', 'below');
  await taras.sees('A4', 'below');
  await olena.startTyping('A3', 'draft');

  await taras.openCellMenu('A3');
  await taras.menuItem('Видалити рядок 3').click();

  await expect(
    olena.notice('Комірку A3 видалили, поки ви її редагували. Ваш текст: draft'),
  ).toBeVisible();
  await olena.sees('A3', 'below');
  await taras.sees('A3', 'below');
});
