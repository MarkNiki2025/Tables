import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { invite } from '../support/invitations.ts';
import { registerFromInvitation } from '../support/registration.ts';
import { test } from '../support/shared-sheet.ts';

test.use({ actionTimeout: 10_000 });

test('an invited person registers from the link, edits, and loses the sheet when removed', async ({
  sharedSheet: { olena },
  browser,
}) => {
  test.setTimeout(150_000);
  const email = `${randomUUID()}@example.com`;
  const link = await invite(olena.page, email);

  const context = await browser.newContext({ locale: 'uk-UA' });
  const guest = await context.newPage();
  await guest.goto(link);
  await expect(guest).toHaveURL(/\/invite$/);
  await registerFromInvitation(guest, 'Ivan');
  await guest.getByRole('button', { name: 'Приєднатися' }).click();
  await guest.getByRole('gridcell', { name: /^Комірка A1:/ }).click();
  await guest.keyboard.type('hello');
  await guest.keyboard.press('Enter');
  await olena.sees('A1', 'hello');

  const dialog = olena.page.getByRole('dialog').first();
  await dialog.getByRole('button', { name: 'Закрити' }).click();
  await olena.page.getByRole('button', { name: 'Поділитися' }).click();
  const askToRemove = async () => {
    await dialog.getByRole('button', { name: 'Дії для Ivan' }).click();
    await olena.page.getByRole('menuitem', { name: 'Прибрати' }).click();
  };
  const question = olena.page.getByRole('dialog', { name: 'Прибрати Ivan?' });
  await askToRemove();
  await question.press('Escape');
  await expect(question).toBeHidden();
  await askToRemove();
  await question.getByRole('button', { name: 'Прибрати' }).click();
  await expect(guest.getByText('ваш доступ до неї забрали')).toBeVisible();
  await guest.reload();
  await expect(guest.getByRole('alert')).toBeVisible();
  await expect(guest.getByRole('gridcell')).toHaveCount(0);
  await context.close();
});
