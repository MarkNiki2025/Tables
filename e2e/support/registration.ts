import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';

const SIGN_UP_LIMIT_RESETS_MS = 90_000;
const RETRY_AFTER_MS = 15_000;

export async function registerFromInvitation(page: Page, name: string): Promise<void> {
  await page.getByRole('link', { name: 'Створити обліковий запис' }).click();
  await page.getByRole('textbox', { name: 'Ім’я' }).fill(name);
  await page.getByLabel('Пароль', { exact: true }).fill(randomUUID());
  await expect(async () => {
    await page.getByRole('button', { name: 'Створити обліковий запис' }).click();
    await expect(page.getByRole('button', { name: 'Приєднатися' })).toBeVisible();
  }).toPass({ timeout: SIGN_UP_LIMIT_RESETS_MS, intervals: [RETRY_AFTER_MS] });
}
