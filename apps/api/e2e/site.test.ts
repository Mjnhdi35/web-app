// The built public site against the built API: it shows what an endpoint makes public.
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createScratchDatabase } from '@web-app/adapter-postgres/testing';
import { createClient } from '@web-app/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const main = fileURLToPath(new URL('../dist/main.js', import.meta.url));
const web = fileURLToPath(new URL('../../web/', import.meta.url));
const next = createRequire(new URL('../../web/package.json', import.meta.url)).resolve(
  'next/dist/bin/next',
);
const url = process.env['DATABASE_URL'];
const adminToken = randomBytes(32).toString('hex');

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
  throw new Error(`nothing answers at ${address}`);
}

async function stop(server: ChildProcess | undefined): Promise<void> {
  if (server === undefined || server.exitCode !== null) return;
  const closed = once(server, 'close');
  server.kill();
  await closed;
}

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('the public site', () => {
  let database: { url: string; drop: () => Promise<void> };
  let api: ChildProcess | undefined;
  let site: ChildProcess | undefined;
  let siteUrl: string;

  beforeAll(async () => {
    database = await createScratchDatabase(url ?? '');
    const apiPort = await freePort();
    const apiUrl = `http://127.0.0.1:${String(apiPort)}`;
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

    const admin = createClient({ baseUrl: apiUrl, token: adminToken });
    const column = (name: string) => ({ name, type: 'string', is_nullable: true });
    const plan = await admin.schema.plan([
      { kind: 'create_table', table: 'post', columns: [column('title'), column('secret')] },
    ]);
    await admin.schema.apply(plan);
    await admin.records.create('post', [{ title: 'First post', secret: 'not for the site' }]);
    await admin.endpoints.create({ name: 'posts', table: 'post' });
    await admin.endpoints.setMethod('posts', 'get', { is_public: true, fields: ['title'] });

    const sitePort = await freePort();
    siteUrl = `http://127.0.0.1:${String(sitePort)}`;
    site = spawn(process.execPath, [next, 'start', '--port', String(sitePort)], {
      cwd: web,
      env: { ...process.env, API_URL: apiUrl, ADMIN_URL: siteUrl },
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    await answering(site, siteUrl);
  });

  afterAll(async () => {
    await stop(site);
    await stop(api);
    await database.drop();
  });

  it.each(['/site/list/1', '/site/item/1'])('shows the public fields on %s', async (path) => {
    const response = await fetch(`${siteUrl}${path}`);
    const page = await response.text();
    expect(response.status).toBe(200);
    expect(page).toContain('First post');
    expect(page).not.toContain('not for the site');
  });

  // The page is already on its way when the record turns out to be missing, so the status
  // is 200 and the content says it.
  it.each(['/site/item/2', '/site/item/x', '/site/list/0'])('has no page at %s', async (path) => {
    const page = await (await fetch(`${siteUrl}${path}`)).text();
    expect(page).toContain('NEXT_HTTP_ERROR_FALLBACK;404');
  });

  it('keeps the admin behind sign-in', async () => {
    const response = await fetch(`${siteUrl}/admin/model`, { redirect: 'manual' });
    expect(response.headers.get('location')).toBe('/admin/sign-in');
  });

  it('asks for a session on every page of the admin, and on none outside it', async () => {
    const inside = ['', '/model', '/model/post', '/content/post', '/content/post/new', '/users'];
    for (const path of [...inside, '/users/1', '/roles', '/roles/1', '/endpoints', '/sessions']) {
      const response = await fetch(`${siteUrl}/admin${path}`, { redirect: 'manual' });
      expect([path, response.headers.get('location')]).toEqual([path, '/admin/sign-in']);
    }
    for (const path of ['/site', '/admin/sign-in']) {
      expect((await fetch(`${siteUrl}${path}`, { redirect: 'manual' })).status).toBe(200);
    }
    expect((await fetch(`${siteUrl}/model`, { redirect: 'manual' })).status).toBe(404);
  });
});
