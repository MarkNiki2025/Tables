import { expect } from '@playwright/test';
import { test } from '../support/shared-sheet.ts';

test('an edit and its formula appear for the other user at once', async ({ sharedSheet }) => {
  const { olena, taras } = sharedSheet;

  await olena.enter('A1', '21');
  await taras.sees('A1', '21');
  await taras.enter('B1', '=A1*2');
  await olena.sees('B1', '42');

  await olena.enter('A1', '50');
  await taras.sees('B1', '100');
});

test('the second edit of one cell is refused and can be restored', async ({ sharedSheet }) => {
  const { olena, taras } = sharedSheet;
  await olena.enter('B1', '=A1+1');
  await taras.sees('B1', '1');

  const editor = await taras.startTyping('A1', '7');
  await olena.enter('A1', '5');
  await taras.sees('B1', '6');
  await expect(editor).toHaveValue('7');
  await editor.press('Enter');

  await expect(taras.notice('Цю комірку щойно змінив Olena.')).toBeVisible();
  await taras.sees('A1', '5');
  await taras.button('Відновити моє значення').click();
  await olena.sees('A1', '7');
  await taras.sees('A1', '7');
});

test('edits made on both sides of a lost connection meet after it returns', async ({
  sharedSheet,
}) => {
  const { olena, taras } = sharedSheet;
  await taras.goOffline();

  await taras.enter('A1', 'offline');
  await expect(taras.notice('Немає зв’язку. Зберігаємо ще раз…')).toBeVisible();
  await expect(taras.notice('Зміни інших людей зараз не надходять.')).toBeVisible();
  await olena.enter('A2', 'online');
  await olena.sees('A2', 'online');
  await olena.sees('A1', '');
  await taras.sees('A2', '');
  await taras.goOnline();

  await taras.sees('A2', 'online');
  await olena.sees('A1', 'offline');
  await expect(taras.notice('Зміни інших людей зараз не надходять.')).toBeHidden();
});

test('each user sees where the other one is until they leave', async ({ sharedSheet }) => {
  const { olena, taras } = sharedSheet;

  await olena.pointAt('B2');
  await taras.pointAt('C3');
  await expect(taras.cursorOf('Olena', 'B2')).toBeVisible();
  await expect(olena.cursorOf('Taras', 'C3')).toBeVisible();
  await expect(olena.peopleHere()).toContainText('Taras');

  await taras.pointAt('A4');
  await expect(olena.cursorOf('Taras', 'A4')).toBeVisible();
  await expect(olena.cursorOf('Taras', 'C3')).toBeHidden();

  await taras.leaveSheet();
  await expect(olena.cursorOf('Taras', 'A4')).toBeHidden();
  await expect(olena.peopleHere()).toBeHidden();
});

test('a clicked cell in column A is not hidden behind the row numbers', async ({ sharedSheet }) => {
  const { olena } = sharedSheet;
  await olena.scrollGridSideways(60);

  await olena.pointAt('A3');

  await expect.poll(() => olena.widthHiddenByRowNumbers('A3')).toBeLessThanOrEqual(1);
});

test('another person sees a selected range change and go away', async ({ sharedSheet }) => {
  const { olena, taras } = sharedSheet;

  await expect(olena.peopleHere()).toContainText('Taras');
  await olena.dragBetween('B2', 'D5');
  await expect.poll(() => taras.othersSelectedCells()).toBe(12);
  await expect(taras.cursorOf('Olena', 'B2')).toBeVisible();
  await expect(taras.cursorOf('Olena', 'D5')).toBeHidden();

  await olena.press('Shift+ArrowUp');
  await olena.press('Shift+ArrowLeft');
  await expect.poll(() => taras.othersSelectedCells()).toBe(6);

  await olena.leaveSheet();
  await expect.poll(() => taras.othersSelectedCells()).toBe(0);
});
