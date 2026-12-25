import { randomUUID } from 'node:crypto';
import {
  expect,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';

interface SignedIn {
  accessToken: string;
  user: { id: string };
}

export class Person {
  readonly id: string;
  private readonly context: BrowserContext;
  private readonly page: Page;
  private readonly accessToken: string;

  private constructor(context: BrowserContext, page: Page, { accessToken, user }: SignedIn) {
    this.context = context;
    this.page = page;
    this.accessToken = accessToken;
    this.id = user.id;
  }

  static async signUp(browser: Browser, name: string): Promise<Person> {
    const context = await browser.newContext({ locale: 'uk-UA' });
    const response = await context.request.post('/api/auth/register', {
      data: { name, email: `${randomUUID()}@example.com`, password: randomUUID(), locale: 'uk' },
    });
    expect(response.status()).toBe(201);
    return new Person(context, await context.newPage(), (await response.json()) as SignedIn);
  }

  async createSheet(name: string): Promise<string> {
    const response = await this.context.request.post('/api/sheets', {
      headers: { Authorization: `Bearer ${this.accessToken}` },
      data: { name },
    });
    expect(response.status()).toBe(201);
    return ((await response.json()) as { id: string }).id;
  }

  async openSheet(sheetId: string): Promise<void> {
    const joined = this.page.waitForEvent('websocket');
    await this.page.goto(`/sheets/${sheetId}`);
    await joined;
    await expect(this.cell('A1')).toBeVisible();
  }

  async startTyping(address: string, text: string): Promise<Locator> {
    await this.cell(address).click();
    await this.cell(address).press('Enter');
    const editor = this.page.getByRole('textbox', { name: `Комірка ${address}`, exact: true });
    await editor.fill(text);
    return editor;
  }

  async enter(address: string, text: string): Promise<void> {
    const editor = await this.startTyping(address, text);
    await editor.press('Enter');
  }

  async sees(address: string, text: string): Promise<void> {
    await expect(this.cell(address).locator('[data-cell-content]')).toHaveText(text, {
      timeout: 15_000,
    });
  }

  async pointAt(address: string): Promise<void> {
    await this.cell(address).click();
  }

  cursorOf(name: string, address: string): Locator {
    return this.cell(address).getByText(name, { exact: true });
  }

  peopleHere(): Locator {
    return this.page.getByRole('region', { name: 'Також у таблиці' });
  }

  async scrollGridSideways(pixels: number): Promise<void> {
    await this.page.getByRole('columnheader', { name: 'C', exact: true }).hover();
    await this.page.mouse.wheel(pixels, 0);
  }

  async widthHiddenByRowNumbers(address: string): Promise<number> {
    const column = address.charCodeAt(0) - 'A'.charCodeAt(0);
    const rowNumber = this.page.getByRole('rowheader', { name: address.slice(1), exact: true });
    const row = this.page.getByRole('row').filter({ has: rowNumber });
    const cell = await row.getByRole('gridcell').nth(column).boundingBox();
    const header = await rowNumber.boundingBox();
    if (!cell || !header) return Number.NaN;
    return Math.max(0, header.x + header.width - cell.x);
  }

  notice(text: string): Locator {
    return this.page.getByText(text);
  }

  button(name: string): Locator {
    return this.page.getByRole('button', { name });
  }

  async goOffline(): Promise<void> {
    await this.context.setOffline(true);
  }

  async goOnline(): Promise<void> {
    await this.context.setOffline(false);
  }

  async leave(): Promise<void> {
    await this.context.close();
  }

  private cell(address: string): Locator {
    return this.page.getByRole('gridcell', { name: new RegExp(`^Комірка ${address}(:|$)`) });
  }
}
