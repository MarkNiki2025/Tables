import { test as base } from '@playwright/test';
import { addEditor } from './database.ts';
import { Person } from './person.ts';
import { readSettings } from './settings.ts';

interface SharedSheet {
  olena: Person;
  taras: Person;
}

export const test = base.extend<{ sharedSheet: SharedSheet }, { people: SharedSheet }>({
  people: [
    async ({ browser }, use) => {
      const olena = await Person.signUp(browser, 'Olena');
      const taras = await Person.signUp(browser, 'Taras');
      await use({ olena, taras });
      await Promise.all([olena.leave(), taras.leave()]);
    },
    { scope: 'worker' },
  ],
  sharedSheet: async ({ people }, use) => {
    const { olena, taras } = people;
    const sheetId = await olena.createSheet('Budget');
    addEditor(readSettings().databaseUrl, sheetId, taras.id);
    await Promise.all([olena.openSheet(sheetId), taras.openSheet(sheetId)]);
    await use(people);
    await Promise.all([olena.resetAfterTest(), taras.resetAfterTest()]);
  },
});
