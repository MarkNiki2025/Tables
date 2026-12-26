import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';
import { readSettings } from './settings.ts';

const INVITATION_LINK = /http\S+\/invite#[\w-]+/g;

export async function invite(owner: Page, email: string): Promise<string> {
  const { serverLog } = readSettings();
  const linksInLog = async () => (await readFile(serverLog, 'utf8')).match(INVITATION_LINK) ?? [];
  const earlier = (await linksInLog()).length;
  await owner.getByRole('button', { name: 'Поділитися' }).click();
  const dialog = owner.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Електронна пошта' }).fill(email);
  await dialog.getByRole('button', { name: 'Запросити' }).click();
  await expect(dialog.getByRole('alert')).toContainText(email);
  await expect.poll(async () => (await linksInLog()).length).toBeGreaterThan(earlier);
  return (await linksInLog()).at(-1) ?? '';
}
