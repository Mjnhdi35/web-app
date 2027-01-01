// The built admin in a real browser. `playwright-core` downloads none: it drives the installed
// Chrome, or Edge on Windows.
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const app = fileURLToPath(new URL('..', import.meta.url));
const next = createRequire(import.meta.url).resolve('next/dist/bin/next');
const channel =
  process.env['BROWSER_CHANNEL'] ?? (process.platform === 'win32' ? 'msedge' : 'chrome');

async function freePort(): Promise<number> {
  const probe = createServer().listen(0);
  await once(probe, 'listening');
  const address = probe.address();
  probe.close();
  if (address === null || typeof address === 'string') throw new Error('no TCP address');
  return address.port;
}

describe('the admin', () => {
  let server: ChildProcess | undefined;
  let browser: Browser | undefined;
  let baseUrl: string;

  beforeAll(async () => {
    const port = await freePort();
    baseUrl = `http://127.0.0.1:${String(port)}`;
    server = spawn(process.execPath, [next, 'start', '--port', String(port)], {
      cwd: app,
      // Required by a production server; no page of this test reaches the API.
      env: { ...process.env, API_URL: 'http://127.0.0.1:1', ADMIN_URL: baseUrl },
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    for (let attempt = 0; ; attempt += 1) {
      try {
        if ((await fetch(baseUrl)).ok) break;
      } catch (error) {
        if (server.exitCode !== null || attempt >= 100) throw error;
      }
      await sleep(100);
    }
    browser = await chromium.launch({ channel });
  });

  afterAll(async () => {
    await browser?.close();
    if (server !== undefined && server.exitCode === null) {
      const closed = once(server, 'close');
      server.kill();
      await closed;
    }
  });

  it('sends a visitor to sign in, without an error', async () => {
    if (browser === undefined) throw new Error('no browser');
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });

    // The console message of a failed request does not name it.
    page.on('response', (answer) => {
      if (answer.status() >= 400) errors.push(`${String(answer.status())} ${answer.url()}`);
    });

    const response = await page.goto(baseUrl, { waitUntil: 'networkidle' });

    expect(response?.status()).toBe(200);
    await page.getByLabel('Password').waitFor({ timeout: 5000 });
    expect(new URL(page.url()).pathname).toBe('/admin/sign-in');
    expect(errors).toEqual([]);
  });
});
