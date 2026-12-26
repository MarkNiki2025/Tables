import { randomUUID } from 'node:crypto';
import {
  expect,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';

const DEFAULT_WINDOW = { width: 1280, height: 720 };
const TOO_MANY_REQUESTS = 429;
const SIGN_UP_WAIT_SECONDS = 60;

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
    const context = await browser.newContext({
      locale: 'uk-UA',
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const register = () =>
      context.request.post('/api/auth/register', {
        data: { name, email: `${randomUUID()}@example.com`, password: randomUUID(), locale: 'uk' },
      });
    let response = await register();
    for (let retry = 0; response.status() === TOO_MANY_REQUESTS && retry < 2; retry++) {
      const seconds = Number(response.headers()['retry-after'] ?? SIGN_UP_WAIT_SECONDS);
      await new Promise((resolve) => setTimeout(resolve, (seconds + 1) * 1000));
      response = await register();
    }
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

  async reopenSheet(): Promise<void> {
    await this.page.reload();
    await expect(this.cell('A1')).toBeVisible();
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
    const editor = this.cellEditor(address);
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

  async press(keys: string, times = 1): Promise<void> {
    for (let pressed = 0; pressed < times; pressed++) await this.page.keyboard.press(keys);
  }

  async type(text: string): Promise<void> {
    await this.page.keyboard.type(text);
  }

  cellName(): Locator {
    return this.page.locator('[data-cell-name]');
  }

  async scrollGridTo(top: number, left = 0): Promise<void> {
    await this.page.locator('[data-grid-viewport]').evaluate(
      (viewport, [y, x]) => {
        viewport.scrollTo(x ?? 0, y ?? 0);
      },
      [top, left],
    );
  }

  async hiddenPartOf(address: string): Promise<number> {
    return this.cell(address).evaluate((cell) => {
      const viewport = cell.closest('[data-grid-viewport]');
      const header = viewport?.querySelector('thead th');
      const rowHeader = cell.parentElement?.firstElementChild;
      if (!viewport || !header || !rowHeader) return Number.NaN;
      const box = viewport.getBoundingClientRect();
      const shown = {
        top: header.getBoundingClientRect().bottom,
        left: rowHeader.getBoundingClientRect().right,
        bottom: box.top + viewport.clientTop + viewport.clientHeight,
        right: box.left + viewport.clientLeft + viewport.clientWidth,
      };
      const rect = cell.getBoundingClientRect();
      return Math.max(
        0,
        shown.top - rect.top,
        rect.bottom - shown.bottom,
        shown.left - rect.left,
        rect.right - shown.right,
      );
    });
  }

  async dragFrom(address: string, to: { belowGridBy: number }, holdMs: number): Promise<void> {
    const start = await this.cell(address).boundingBox();
    const grid = await this.page.locator('[data-grid-viewport]').boundingBox();
    if (!start || !grid) throw new Error('grid is not shown');
    await this.page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await this.page.mouse.down();
    await this.page.mouse.move(start.x + start.width / 2, grid.y + grid.height + to.belowGridBy, {
      steps: 5,
    });
    await this.page.waitForTimeout(holdMs);
    await this.page.mouse.up();
  }

  async dragBetween(from: string, to: string): Promise<void> {
    const start = await this.cell(from).boundingBox();
    const end = await this.cell(to).boundingBox();
    if (!start || !end) throw new Error('cells are not shown');
    await this.page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await this.page.mouse.down();
    await this.page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 5 });
    await this.page.mouse.up();
  }

  async resizeWindow(height: number): Promise<void> {
    await this.page.setViewportSize({ width: 1280, height });
  }

  othersSelectedCells(): Promise<number> {
    return this.page.locator('[data-remote-selection]').count();
  }

  async mountedRows(): Promise<number> {
    return this.page.locator('tbody tr[data-row]').count();
  }

  shownRowCount(): Promise<string | null> {
    return this.page.getByRole('grid').getAttribute('aria-rowcount');
  }

  async pageOverflow(): Promise<number> {
    return this.page.locator('html').evaluate((root) => root.scrollHeight - root.clientHeight);
  }

  async spaceBelowGrid(): Promise<number> {
    return this.page
      .locator('[data-grid-viewport]')
      .evaluate((grid) => window.innerHeight - grid.getBoundingClientRect().bottom);
  }

  notice(text: string | RegExp): Locator {
    return this.page.getByText(text).and(this.page.locator(':not([data-toast-announcer])'));
  }

  button(name: string): Locator {
    return this.page.getByRole('button', { name });
  }

  async confirmInDialog(name: string): Promise<void> {
    await this.page.getByRole('dialog').getByRole('button', { name, exact: true }).click();
  }

  cellEditor(address: string): Locator {
    return this.page.getByRole('textbox', { name: `Комірка ${address}`, exact: true });
  }

  menuItem(name: string): Locator {
    return this.page.getByRole('menuitem', { name, exact: true });
  }

  async openCellMenu(address: string): Promise<void> {
    await this.cell(address).click({ button: 'right' });
  }

  async goOffline(): Promise<void> {
    await this.context.setOffline(true);
  }

  async goOnline(): Promise<void> {
    await this.context.setOffline(false);
  }

  async leaveSheet(): Promise<void> {
    await this.page.goto('/');
  }

  async resetAfterTest(): Promise<void> {
    await this.context.setOffline(false);
    await this.page.setViewportSize(DEFAULT_WINDOW);
    await this.page.goto('about:blank');
  }

  async leave(): Promise<void> {
    await this.context.close();
  }

  private cell(address: string): Locator {
    return this.page.getByRole('gridcell', { name: new RegExp(`^Комірка ${address}(:|$)`) });
  }
}
