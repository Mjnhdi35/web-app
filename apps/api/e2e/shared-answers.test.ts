// Two built APIs that share answers and notices through one Redis.
import { randomBytes } from 'node:crypto';
import { createScratchDatabase } from '@web-app/adapter-postgres/testing';
import { createClient } from '@web-app/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApi, type Api } from './programs.ts';

const url = process.env['DATABASE_URL'];
// The server of `compose.yaml`, in a database of it that the other tests leave alone.
const shared = { REDIS_URL: 'redis://127.0.0.1:56379/3', CACHE_TTL_SECONDS: '3600' };
/** New each time, because the server remembers the run before. */
const table = `note_${randomBytes(6).toString('hex')}`;

// Needs a real PostgreSQL and a real Redis or Valkey.
describe.skipIf(url === undefined)('two processes with one Redis', () => {
  let database: { url: string; drop: () => Promise<void> };
  const running: Api[] = [];
  const start = async (env: Readonly<Record<string, string>> = shared) => {
    const api = await startApi(database.url, env);
    running.push(api);
    return { api, client: createClient({ baseUrl: api.url, token: api.token }) };
  };
  const titles = async ({ url: address }: Api) => {
    const notes = await createClient({ baseUrl: address }).endpoint('notes').list();
    return notes.map((note) => note['title']);
  };

  let one: Awaited<ReturnType<typeof start>>;
  let two: Awaited<ReturnType<typeof start>>;

  beforeAll(async () => {
    database = await createScratchDatabase(url ?? '');
    one = await start();
    two = await start();
    const { schema, records, endpoints } = one.client;
    const columns = [{ name: 'title', type: 'string', is_nullable: true }];
    await schema.apply(await schema.plan([{ kind: 'create_table', table, columns }]));
    await records.create(table, [{ title: 'first' }]);
    await endpoints.create({ name: 'notes', table });
    await endpoints.setMethod('notes', 'get', { is_public: true, fields: ['title'] });
  });

  afterAll(async () => {
    for (const api of running) await api.stop();
    await database.drop();
  });

  it('show at once what the other has written', async () => {
    for (let time = 1; time <= 5; time += 1) {
      const title = `title ${String(time)}`;
      await titles(two.api);
      await one.client.records.update(table, { ids: [1] }, { title });
      await expect(titles(two.api)).resolves.toEqual([title]);
    }
  });

  it('keep an answer, which a process outside the circle cannot end', async () => {
    const before = await titles(two.api);
    const outside = await start({});
    await outside.client.records.update(table, { ids: [1] }, { title: 'from outside' });
    await expect(titles(one.api)).resolves.toEqual(before);
    await one.client.records.update(table, { ids: [1] }, { title: 'from inside' });
    await expect(titles(two.api)).resolves.toEqual(['from inside']);
  });

  it('name the endpoint to who listens at the other, and end the stream when they stop', async () => {
    const third = await start();
    const response = await fetch(`${third.api.url}/changes`);
    const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
    let text = '';
    const more = async () => {
      const part = await reader?.read();
      text += part?.value ?? '';
      return part?.done;
    };
    await more();
    await one.client.records.create(table, [{ title: 'second' }]);
    while (!text.includes('data:')) await more();
    expect(text).toContain('data: {"endpoint":"notes"}');

    const begun = Date.now();
    await expect(third.api.drain()).resolves.toBe(0);
    expect(Date.now() - begun).toBeLessThan(4000);
    while ((await more()) !== true);
  });

  it('hide at once what the other has closed', async () => {
    await titles(two.api);
    await one.client.endpoints.removeMethod('notes', 'get');
    await expect(titles(two.api)).rejects.toMatchObject({ status: 401 });
  });
});
