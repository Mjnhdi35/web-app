// The frame of the admin in a real browser: its look, on a phone, by keyboard.
import { randomBytes } from 'node:crypto';
import { createScratchDatabase } from '@web-app/adapter-postgres/testing';
import { createClient } from '@web-app/sdk';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { channel, startApi, startWeb, type Program } from './programs.ts';

const url = process.env['DATABASE_URL'];
const password = randomBytes(12).toString('hex');
const screens = [
  '',
  '/model',
  '/model/new',
  '/model/product/relations',
  '/model/product',
  '/content/product',
  '/content/product/new',
  '/endpoints',
  '/endpoints/catalog',
  '/users',
  '/users/1',
  '/roles',
  '/roles/1',
];

// Paints what lies behind each text, then the text, on one pixel, so any colour syntax and
// transparency is measured as it is seen. Answers the texts below the ratio of WCAG AA.
const faintTexts = `(() => {
  const pen = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
  const light = () => {
    const [r, g, b] = [...pen.getImageData(0, 0, 1, 1).data].map((value) => {
      const part = value / 255;
      return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const paint = (colour) => { pen.fillStyle = colour; pen.fillRect(0, 0, 1, 1); };
  const faint = new Set();
  for (const element of document.querySelectorAll('body *')) {
    const own = [...element.childNodes].some((node) => node.nodeType === 3 && node.data.trim());
    if (!own || !element.checkVisibility() || element.closest(':disabled, script, .sr-only')) continue;
    const behind = [];
    for (let at = element; at; at = at.parentElement) behind.unshift(getComputedStyle(at));
    paint('white');
    for (const style of behind) paint(style.backgroundColor);
    const ground = light();
    paint(getComputedStyle(element).color);
    const text = light();
    const ratio = (Math.max(ground, text) + 0.05) / (Math.min(ground, text) + 0.05);
    if (ratio < 4.5) faint.add(element.textContent.trim().slice(0, 30) + ' ' + ratio.toFixed(2));
  }
  return [...faint];
})()`;

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('the frame of the admin', () => {
  let database: { url: string; drop: () => Promise<void> };
  let api: Program | undefined;
  let admin: Program | undefined;
  let browser: Browser | undefined;
  let context: BrowserContext;
  let page: Page;

  beforeAll(async () => {
    database = await createScratchDatabase(url ?? '');
    const started = await startApi(database.url);
    api = started;
    const operator = createClient({ baseUrl: started.url, token: started.token });
    const role = await operator.roles.create({ name: 'owner', is_administrator: true });
    for (const email of ['ann@example.test', 'bob@example.test']) {
      await operator.users.setRole(await operator.users.create({ email, password }), role);
    }
    const names = ['title', 'a_rather_long_name_of_a_column', 'note', 'price', 'colour'];
    const columns = names.map((name) => ({ name, type: 'string', is_nullable: true }));
    await operator.schema.apply(
      await operator.schema.plan([
        { kind: 'create_table', table: 'product', columns, description: 'What the shop sells' },
      ]),
    );
    const long = 'A long value without an end in sight. '.repeat(5);
    await operator.records.create('product', [{ title: 'Green tea', note: long, price: long }]);
    await operator.endpoints.create({ name: 'catalog', table: 'product' });
    admin = await startWeb(started.url);
    browser = await chromium.launch({ channel });
  });

  afterAll(async () => {
    await browser?.close();
    await admin?.stop();
    await api?.stop();
    await database.drop();
  });

  beforeEach(async () => {
    if (browser === undefined || admin === undefined) throw new Error('nothing runs');
    context = await browser.newContext({ baseURL: admin.url, colorScheme: 'light' });
    context.setDefaultTimeout(8000);
    page = await context.newPage();
    await signIn(page, 'ann@example.test');
    await page.getByRole('heading', { name: 'Content' }).waitFor();
  });

  afterEach(async () => {
    await context.close();
  });

  async function signIn(tab: Page, email: string) {
    await tab.goto('/admin/sign-in');
    await tab.getByLabel('Email').fill(email);
    await tab.getByLabel('Password').fill(password);
    await tab.getByRole('button', { name: 'Sign in' }).click();
    // Else the next address opened in this tab meets the one it is still on its way to.
    await tab.waitForURL('**/admin');
  }
  const open = async (path: string) => {
    await page.goto(`/admin${path}`);
    await page.getByRole('heading', { level: 1 }).waitFor();
    await page.waitForLoadState('networkidle');
  };
  const marks = () => page.evaluate('({ ...document.documentElement.dataset })');
  const ground = () => page.evaluate('getComputedStyle(document.body).backgroundColor');

  it('fits every screen in 375 pixels', async () => {
    await page.setViewportSize({ width: 375, height: 700 });
    for (const path of screens) {
      await open(path);
      const width = await page.evaluate('document.documentElement.scrollWidth');
      expect([path, width]).toEqual([path, 375]);
    }
  });

  it('opens the menu of a phone and follows a link with the keyboard alone', async () => {
    await page.setViewportSize({ width: 375, height: 700 });
    const menu = page.getByRole('dialog', { name: 'Menu' });
    await page.getByRole('button', { name: 'Menu' }).focus();
    await page.keyboard.press('Enter');
    await menu.waitFor();
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'detached' });

    await page.keyboard.press('Enter');
    await menu.waitFor();
    const reached = () => page.evaluate('document.activeElement.textContent');
    for (let step = 0; step < 20; step += 1) {
      await page.keyboard.press('Tab');
      if ((await reached()) === 'Users') break;
    }
    await expect(reached()).resolves.toBe('Users');
    await page.keyboard.press('Enter');
    await page.getByRole('heading', { name: 'Users', exact: true }).waitFor();
    await menu.waitFor({ state: 'detached' });
  });

  it('remembers the look and shows it before any module has loaded', async () => {
    const white = await ground();
    await page.getByRole('button', { name: 'Appearance' }).click();
    for (const name of ['dark', 'violet', 'compact', 'round', 'large']) {
      await page.getByRole('radio', { name, exact: true }).check({ force: true });
    }
    await page.getByRole('button', { name: 'Done' }).click();
    const chosen = {
      mode: 'dark',
      accent: 'violet',
      density: 'compact',
      corners: 'round',
      text: 'large',
    };
    await expect(marks()).resolves.toEqual(chosen);
    const dark = await ground();
    expect(dark).not.toBe(white);

    await page.route('**/_next/**/*.js*', (route) => route.abort());
    await page.reload();
    await expect(marks()).resolves.toEqual(chosen);
    await expect(ground()).resolves.toBe(dark);
  });

  it('follows the system until something else is chosen', async () => {
    const white = await ground();
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(ground()).resolves.not.toBe(white);
    await page.getByRole('button', { name: 'Appearance' }).click();
    await page.getByRole('radio', { name: 'light', exact: true }).check({ force: true });
    await expect(ground()).resolves.toBe(white);
  });

  it('keeps every text readable in each colour, light and dark', async () => {
    const faint: unknown[] = [];
    for (const path of ['/model/product', '/content/product', '/roles']) {
      await open(path);
      // A colour on its way to another is not what is read.
      await page.addStyleTag({ content: '* { transition: none !important }' });
      for (const accent of ['neutral', 'blue', 'green', 'violet', 'rose', 'amber']) {
        for (const mode of ['light', 'dark']) {
          const mark = `Object.assign(document.documentElement.dataset, { mode: '${mode}', accent: '${accent}' })`;
          await page.evaluate(mark);
          const found: unknown = await page.evaluate(faintTexts);
          if (Array.isArray(found) && found.length > 0) faint.push({ path, accent, mode, found });
        }
      }
    }
    expect(faint).toEqual([]);
  });

  it('stops a page when another account signs in in another tab', async () => {
    const other = await context.newPage();
    await signIn(other, 'bob@example.test');
    const notice = page.getByRole('dialog', { name: 'Another account signed in' });
    await notice.getByText('bob@example.test signed in').waitFor();
    await signIn(other, 'ann@example.test');
    await notice.waitFor({ state: 'detached' });
  });
});
