import { test as base } from '@playwright/test';
import { addEditor } from './database.ts';
import { Person } from './person.ts';
import { readSettings } from './settings.ts';

interface SharedSheet {
  olena: Person;
  taras: Person;
}

const SIGN_UP_WAIT_MS = 150_000;

export const test = base.extend<{ sharedSheet: SharedSheet }>({
  sharedSheet: [
    async ({ browser }, use) => {
      const olena = await Person.signUp(browser, 'Olena');
      const taras = await Person.signUp(browser, 'Taras');
      const sheetId = await olena.createSheet('Budget');
      addEditor(readSettings().databaseUrl, sheetId, taras.id);
      await Promise.all([olena.openSheet(sheetId), taras.openSheet(sheetId)]);
      await use({ olena, taras });
      await Promise.all([olena.leave(), taras.leave()]);
    },
    { timeout: SIGN_UP_WAIT_MS },
  ],
});
