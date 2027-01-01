// One address for the API, the admin and the pages (ADR 0032, lot 7c).
import { randomBytes } from 'node:crypto';
import { createScratchDatabase } from '@web-app/adapter-postgres/testing';
import { createClient } from '@web-app/sdk';
import { chromium, type Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { channel, freePort, startApi, startWeb, type Api, type Program } from './programs.ts';

const url = process.env['DATABASE_URL'];
const email = 'ann@example.test';
const password = randomBytes(12).toString('hex');

// Needs a real PostgreSQL and an installed browser.
describe.skipIf(url === undefined)('one address', () => {
  let database: { url: string; drop: () => Promise<void> };
  let api: Api;
  let web: Program;
  let browser: Browser;
  let base: string;

  beforeAll(async () => {
    database = await createScratchDatabase(url ?? '');
    const webPort = String(await freePort());
    api = await startApi(database.url, {
      WEB_URL: `http://127.0.0.1:${webPort}`,
      TRUSTED_PROXIES: '127.0.0.1',
    });
    base = api.url.replace('127.0.0.1', 'localhost');
    web = await startWeb(api.url, { ADMIN_URL: base, BEHIND_PROXY: 'true' }, webPort);
    const admin = createClient({ baseUrl: base, token: api.token });
    const user = await admin.users.create({ email, password });
    await admin.users.setRole(
      user,
      await admin.roles.create({ name: 'owner', is_administrator: true }),
    );
    browser = await chromium.launch({ channel });
  });

  afterAll(async () => {
    await browser.close();
    await web.stop();
    await api.stop();
    await database.drop();
  });

  it('serves the admin and the API, and a person signs in and works there', async () => {
    const page = await browser.newPage();
    await page.goto(`${base}/admin`);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('link', { name: 'Create table' }).first().waitFor();
    expect(new URL(page.url()).origin).toBe(base);
    // The API does the jobs itself unless told otherwise, and the screen shows them.
    await page.getByRole('link', { name: 'Jobs' }).click();
    await page.getByLabel('State').selectOption('done');
    await expect
      .poll(async () => {
        await page.getByRole('button', { name: 'Refresh' }).click();
        return page.getByRole('cell', { name: 'clean_up' }).count();
      })
      .toBeGreaterThan(0);
    await expect(fetch(`${base}/health`)).resolves.toMatchObject({ status: 200 });
    await expect(fetch(`${base}/system/data/sys_users`)).resolves.toMatchObject({ status: 401 });
    await page.close();
  });

  it('counts a wrong password for the visitor, whatever the visitor claims to be', async () => {
    // Comes from ::1, which is not the trusted address.
    await fetch(`${base.replace('localhost', '[::1]')}/admin/session`, {
      method: 'POST',
      headers: { origin: base, 'content-type': 'application/json', 'x-forwarded-for': '6.6.6.6' },
      body: JSON.stringify({ email, password: 'wrong one' }),
    });
    const admin = createClient({ baseUrl: base, token: api.token });
    const { data } = await admin.records.list('sys_sign_in_attempts');
    expect(data).toMatchObject([{ address: '0:0:0:0::/64', failures: 1 }]);
  });
});
