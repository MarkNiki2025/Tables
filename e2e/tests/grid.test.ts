import { expect } from '@playwright/test';
import { test } from '../support/shared-sheet.ts';

test('the view follows a range extended with the keyboard', async ({ sharedSheet }) => {
  const { olena } = sharedSheet;
  await olena.pointAt('A1');

  await olena.press('Shift+ArrowDown', 40);
  await expect(olena.cellName()).toHaveText(/A1:A41$/);
  await expect.poll(() => olena.hiddenPartOf('A41')).toBeLessThanOrEqual(1);

  await olena.press('Shift+ArrowRight', 15);
  await expect(olena.cellName()).toHaveText(/A1:P41$/);
  await expect.poll(() => olena.hiddenPartOf('P41')).toBeLessThanOrEqual(1);
});

test('a row reached past the bottom edge is shown whole', async ({ sharedSheet }) => {
  const { olena } = sharedSheet;
  await olena.pointAt('A1');

  await olena.press('ArrowDown', 25);

  await expect(olena.cellName()).toHaveText(/A26$/);
  await expect.poll(() => olena.hiddenPartOf('A26')).toBeLessThanOrEqual(1);
});

test('Ctrl+Home and typing bring an active cell back into view', async ({ sharedSheet }) => {
  const { olena } = sharedSheet;
  await olena.pointAt('A1');
  await olena.scrollGridTo(3000);

  await olena.press('Control+Home');
  await expect.poll(() => olena.hiddenPartOf('A1')).toBeLessThanOrEqual(1);

  await olena.press('ArrowRight');
  await olena.scrollGridTo(3000, 2000);
  await olena.type('x');
  await expect.poll(() => olena.hiddenPartOf('B1')).toBeLessThanOrEqual(1);
});

test('dragging below the grid keeps growing the range', async ({ sharedSheet }) => {
  const { olena } = sharedSheet;
  await expect(olena.peopleHere()).toContainText('Taras');

  await olena.dragFrom('B2', { belowGridBy: 30 }, 1500);

  await expect(olena.cellName()).toHaveText(/B2:B(\d+)$/);
  const last = Number((await olena.cellName().textContent())?.match(/B2:B(\d+)$/)?.[1]);
  expect(last).toBeGreaterThan(25);
});

test('the editor page fits the window without its own scroll bar', async ({ sharedSheet }) => {
  const { olena } = sharedSheet;
  for (const height of [720, 900, 1080]) {
    await olena.resizeWindow(height);
    await expect.poll(() => olena.pageOverflow()).toBe(0);
    await expect.poll(() => olena.spaceBelowGrid()).toBeLessThanOrEqual(24);
  }
});

test('moving up past the top edge scrolls the row back into view', async ({ sharedSheet }) => {
  const { olena } = sharedSheet;
  await olena.pointAt('A1');

  await olena.press('ArrowDown', 60);
  await olena.press('ArrowUp', 40);
  await expect(olena.cellName()).toHaveText(/A21$/);
  await expect.poll(() => olena.hiddenPartOf('A21')).toBeLessThanOrEqual(1);

  await olena.scrollGridTo(3000);
  await olena.press('Control+Home');
  await expect.poll(() => olena.hiddenPartOf('A1')).toBeLessThanOrEqual(1);
});

test('an opened sheet mounts only the rows in view', async ({ sharedSheet }) => {
  const { olena } = sharedSheet;

  await olena.reopenSheet();

  expect(await olena.shownRowCount()).toBe('1001');
  expect(await olena.mountedRows()).toBeLessThan(60);
});

test('a formula is built with the mouse and saved', async ({ sharedSheet }) => {
  const { olena, taras } = sharedSheet;
  await olena.enter('B2', '1');
  await olena.enter('B3', '2');
  await olena.enter('B4', '3');

  await olena.pointAt('C2');
  await olena.type('=su');
  await olena.press('Enter');
  await olena.dragBetween('B2', 'B4');
  await expect(olena.cellEditor('C2')).toHaveValue('=SUM(B2:B4');
  await olena.type(')');
  await olena.pointAt('D5');

  await olena.sees('C2', '6');
  await taras.sees('C2', '6');
});
