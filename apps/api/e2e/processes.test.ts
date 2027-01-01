// Two built APIs on one database, as a process manager would run them.
import { setTimeout as sleep } from 'node:timers/promises';
import { createScratchDatabase } from '@web-app/adapter-postgres/testing';
import { createClient, type Client } from '@web-app/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApi, type Api } from './programs.ts';

const url = process.env['DATABASE_URL'];

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('two processes', () => {
  let database: { url: string; drop: () => Promise<void> };
  const running: Api[] = [];

  const start = async () => {
    const api = await startApi(database.url, { DRAIN_SECONDS: '1' });
    running.push(api);
    return { api, client: createClient({ baseUrl: api.url, token: api.token }) };
  };
  const change = async (client: Client, ...changes: object[]) =>
    client.schema.apply(await client.schema.plan(changes), { confirmDataLoss: true });
  const text = (name: string) => ({ name, type: 'string', is_nullable: true });

  let one: Awaited<ReturnType<typeof start>>;
  let two: Awaited<ReturnType<typeof start>>;

  beforeAll(async () => {
    database = await createScratchDatabase(url ?? '');
    one = await start();
    two = await start();
    await change(one.client, { kind: 'create_table', table: 'note', columns: [text('title')] });
  });

  afterAll(async () => {
    for (const api of running) await api.stop();
    await database.drop();
  });

  it('use within seconds what the other has changed', async () => {
    await expect(two.client.records.create('note', [{ title: 'a' }])).resolves.toEqual([1]);
    await change(one.client, { kind: 'add_column', table: 'note', column: text('body') });
    await expect
      .poll(
        () =>
          two.client.records.create('note', [{ body: 'b' }]).then(
            () => 'written',
            () => 'refused',
          ),
        { timeout: 3000, interval: 200 },
      )
      .toBe('written');
  });

  it('refuse a field the other has just deleted as unknown, not as a failure', async () => {
    await two.client.records.create('note', [{ title: 'known here' }]);
    await change(one.client, { kind: 'rename_column', table: 'note', column: 'title', to: 'name' });
    const refused = { status: 400 };
    await expect(two.client.records.create('note', [{ title: 'x' }])).rejects.toMatchObject(
      refused,
    );
    await change(one.client, { kind: 'rename_column', table: 'note', column: 'name', to: 'title' });
    await expect(two.client.records.list('note')).resolves.toHaveProperty('data');
  });

  it('lose no request when one of them stops under load', async () => {
    const third = await start();
    const targets = [one, third];
    const ready = new Set(targets);
    const count = { done: 0, refusedByThird: 0 };
    const failures: unknown[] = [];
    let busy = true;

    // What a proxy does: asks who is ready, and sends requests only there.
    const watch = async () => {
      while (busy) {
        for (const target of targets) {
          const answer = await fetch(`${target.api.url}/ready`).catch(() => undefined);
          if (answer?.ok === true) ready.add(target);
          else ready.delete(target);
        }
        await sleep(50);
      }
    };
    const send = async () => {
      for (let turn = 0; busy; turn += 1) {
        const open = [...ready];
        const target = open[turn % open.length];
        if (target === undefined) throw new Error('nobody is ready');
        try {
          await target.client.records.create('note', [{ title: 'load' }]);
          count.done += 1;
        } catch (error) {
          failures.push(error);
        }
      }
    };
    const work = Promise.all([watch(), ...Array.from({ length: 8 }, send)]);
    await sleep(500);
    const code = await third.api.drain();
    const before = count.done;
    await sleep(300);
    busy = false;
    await work;

    expect(code).toBe(0);
    expect(failures).toEqual([]);
    expect(count.done).toBeGreaterThan(before);
  });
});
