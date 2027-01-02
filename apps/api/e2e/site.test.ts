// The built public site against the built API: it shows what an endpoint makes public.
import { createScratchDatabase } from '@web-app/adapter-postgres/testing';
import { createClient, type Client } from '@web-app/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApi, startWeb, type Program } from './programs.ts';

const url = process.env['DATABASE_URL'];

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('the public site', () => {
  let database: { url: string; drop: () => Promise<void> };
  let api: Program | undefined;
  let site: Program | undefined;
  let siteUrl: string;
  let admin: Client;

  beforeAll(async () => {
    database = await createScratchDatabase(url ?? '');
    const started = await startApi(database.url);
    api = started;
    admin = createClient({ baseUrl: started.url, token: started.token });
    const column = (name: string) => ({ name, type: 'string', is_nullable: true });
    const plan = await admin.schema.plan([
      { kind: 'create_table', table: 'post', columns: [column('title'), column('secret')] },
    ]);
    await admin.schema.apply(plan);
    await admin.records.create('post', [{ title: 'First post', secret: 'not for the site' }]);
    await admin.endpoints.create({ name: 'posts', table: 'post' });
    await admin.endpoints.setMethod('posts', 'get', { is_public: true, fields: ['title'] });

    site = await startWeb(started.url);
    siteUrl = site.url;
  });

  afterAll(async () => {
    await site?.stop();
    await api?.stop();
    await database.drop();
  });

  it.each(['/site/list/1', '/site/item/1'])('shows the public fields on %s', async (path) => {
    const response = await fetch(`${siteUrl}${path}`);
    const page = await response.text();
    expect(response.status).toBe(200);
    expect(page).toContain('First post');
    expect(page).not.toContain('not for the site');
  });

  it('shows a change at the next load', async () => {
    const shown = async () => (await fetch(`${siteUrl}/site/item/1`)).text();
    await shown();
    await admin.records.update('post', { ids: [1] }, { title: 'Changed post' });
    await expect(shown()).resolves.toContain('Changed post');
    await admin.records.update('post', { ids: [1] }, { title: 'First post' });
    await expect(shown()).resolves.toContain('First post');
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
