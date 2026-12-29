// The built admin against the built API, in a real browser: signing in and what it may reach.
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createScratchDatabase } from '@web-app/adapter-postgres/testing';
import { createClient } from '@web-app/sdk';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const main = fileURLToPath(new URL('../dist/main.js', import.meta.url));
const app = fileURLToPath(new URL('../../admin', import.meta.url));
const next = createRequire(`${app}/package.json`).resolve('next/dist/bin/next');
const channel =
  process.env['BROWSER_CHANNEL'] ?? (process.platform === 'win32' ? 'msedge' : 'chrome');
const url = process.env['DATABASE_URL'];
const adminToken = randomBytes(32).toString('hex');
const password = randomBytes(12).toString('hex');

async function freePort(): Promise<number> {
  const probe = createServer().listen(0);
  await once(probe, 'listening');
  const address = probe.address();
  probe.close();
  if (address === null || typeof address === 'string') throw new Error('no TCP address');
  return address.port;
}

async function answering(server: ChildProcess, address: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      if ((await fetch(address)).ok) return;
    } catch (error) {
      if (server.exitCode !== null) throw error;
    }
    await sleep(100);
  }
  throw new Error(`${address} did not answer`);
}

async function stop(server: ChildProcess | undefined): Promise<void> {
  if (server === undefined || server.exitCode !== null) return;
  const closed = once(server, 'close');
  server.kill();
  await closed;
}

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('signing in to the admin', () => {
  let database: { url: string; drop: () => Promise<void> };
  let api: ChildProcess | undefined;
  let admin: ChildProcess | undefined;
  let browser: Browser | undefined;
  let context: BrowserContext;
  let page: Page;
  let base: string;
  let apiUrl: string;

  beforeAll(async () => {
    database = await createScratchDatabase(url ?? '');
    const apiPort = await freePort();
    apiUrl = `http://127.0.0.1:${String(apiPort)}`;
    api = spawn(process.execPath, [main], {
      env: {
        ...process.env,
        DATABASE_URL: database.url,
        PORT: String(apiPort),
        ADMIN_TOKEN: adminToken,
        AUTO_MIGRATE: 'true',
      },
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    await answering(api, `${apiUrl}/health`);

    const operator = createClient({ baseUrl: apiUrl, token: adminToken });
    const owner = await operator.users.create({ email: 'ann@example.test', password });
    await operator.users.create({ email: 'bob@example.test', password });
    const role = await operator.roles.create({ name: 'owner', administrator: true });
    await operator.users.setRole(owner, role);

    const port = await freePort();
    // `localhost`: the browser accepts a `Secure` cookie from it over http.
    base = `http://localhost:${String(port)}`;
    admin = spawn(process.execPath, [next, 'start', '--port', String(port)], {
      cwd: app,
      env: { ...process.env, API_URL: apiUrl, ADMIN_URL: base },
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    await answering(admin, `${base}/sign-in`);
    browser = await chromium.launch({ channel });
  });

  afterAll(async () => {
    await browser?.close();
    await stop(admin);
    await stop(api);
    await database.drop();
  });

  beforeEach(async () => {
    if (browser === undefined) throw new Error('no browser');
    context = await browser.newContext({ baseURL: base });
    page = await context.newPage();
  });

  afterEach(async () => {
    await context.close();
  });

  const signIn = async (email: string, given: string) => {
    await page.goto('/sign-in');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(given);
    await page.getByRole('button', { name: 'Sign in' }).click();
  };
  const session = async () => (await context.cookies()).find((c) => c.name === '__Host-session');
  const problem = () => page.getByRole('alert').filter({ hasText: /\S/ }).textContent();

  it('refuses a wrong password and sets no cookie', async () => {
    await signIn('ann@example.test', 'not the password');

    await expect(problem()).resolves.toBe('the email or password is not right');
    await expect(session()).resolves.toBeUndefined();
  });

  it('keeps out a user who is no administrator', async () => {
    await signIn('bob@example.test', password);

    await expect(problem()).resolves.toBe('this account is not an administrator');
    await expect(session()).resolves.toBeUndefined();
  });

  it('signs an administrator in with a cookie scripts cannot read, and out again', async () => {
    await signIn('ann@example.test', password);
    await page.getByText('ann@example.test').waitFor();

    await expect(session()).resolves.toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: 'Strict',
    });
    await expect(page.evaluate('document.cookie')).resolves.toBe('');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByLabel('Password').waitFor();
    await expect(session()).resolves.toBeUndefined();
  });

  it('forwards to the API for the session, and only what a browser may ask', async () => {
    await signIn('ann@example.test', password);
    await page.getByText('ann@example.test').waitFor();
    const call = async (path: string, options: { method?: string; origin?: string } = {}) => {
      const { method = 'GET', origin = base } = options;
      const answer = await context.request.fetch(path, {
        method,
        headers: { origin },
        data: method === 'GET' ? undefined : { email: 'ann@example.test', password },
      });
      return { status: answer.status(), text: await answer.text() };
    };

    await expect(call('/api/schema/tables')).resolves.toMatchObject({ status: 200 });
    await expect(call('/api/auth/sign-in', { method: 'POST' })).resolves.toMatchObject({
      status: 404,
    });
    await expect(call('/api/data/%2e%2e/auth/sign-in', { method: 'POST' })).resolves.toMatchObject({
      status: 404,
    });
    const foreign = { method: 'POST', origin: 'http://evil.test' };
    await expect(call('/api/roles', foreign)).resolves.toMatchObject({ status: 403 });
    await expect(call('/session', foreign)).resolves.toMatchObject({ status: 403 });
    const signedIn = await call('/session', { method: 'POST' });
    expect(signedIn).toEqual({ status: 204, text: '' });
  });

  it('asks to sign in again when the session was ended elsewhere', async () => {
    await signIn('ann@example.test', password);
    await page.getByText('ann@example.test').waitFor();
    const token = (await session())?.value;
    await createClient({
      baseUrl: apiUrl,
      ...(token === undefined ? {} : { token }),
    }).auth.signOut();

    await page.reload();

    await page.getByLabel('Password').waitFor();
    expect(new URL(page.url()).pathname).toBe('/sign-in');
  });
});
