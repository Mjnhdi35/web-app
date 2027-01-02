import { once } from 'node:events';
import { connect, createServer, type Server, type Socket } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { createClient } from '@redis/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { connectRedis, type Redis } from './index.ts';

// Whoever has the database of `compose.yaml` has the server beside it. The second database of
// the server, so that nothing else is in the way.
const url = process.env['DATABASE_URL'] === undefined ? undefined : 'redis://127.0.0.1:56379/2';
const quiet = () => undefined;

describe.skipIf(url === undefined)('two processes with one Redis', () => {
  const open: Redis[] = [];
  const start = async (log: (line: string) => void = quiet, address = url ?? '') => {
    const redis = await connectRedis(address, log);
    open.push(redis);
    return redis;
  };

  beforeAll(async () => {
    const client = createClient({ url: url ?? '' });
    await client.connect();
    await client.flushDb();
    await client.close();
  });

  afterEach(() => {
    for (const redis of open.splice(0)) redis.close();
  });

  it('share what is kept, for its time', async () => {
    const [one, two] = [await start(), await start()];
    await expect(two.cache.get('a')).resolves.toBeUndefined();
    await one.cache.set('a', 'text', 1);
    await expect(two.cache.get('a')).resolves.toBe('text');
    await sleep(1100);
    await expect(two.cache.get('a')).resolves.toBeUndefined();
  });

  it('share the version of a name until one of them renews it', async () => {
    const [one, two] = [await start(), await start()];
    const versions = await Promise.all([one, two, one, two].map(({ cache }) => cache.version('t')));
    expect(new Set(versions).size).toBe(1);
    await one.cache.renew(['t', 'u']);
    const after = await two.cache.version('t');
    expect(versions).not.toContain(after);
    await expect(one.cache.version('t')).resolves.toBe(after);
  });

  it('both hear a notice, and nothing that is no notice', async () => {
    const [one, two] = [await start(), await start()];
    const heard: string[] = [];
    const note = (who: string) => (names: readonly string[]) => {
      // Other tests may use this server at the same time.
      if (names.includes('adapter-test')) heard.push(who);
    };
    one.notices.listen(note('one'));
    const stop = two.notices.listen(note('two'));
    const client = createClient({ url: url ?? '' });
    await client.connect();
    for (const text of ['no JSON', '{"adapter-test":1}', '[1]', '[]']) {
      await client.publish('wa:changes', text);
    }
    await client.close();
    await one.notices.tell(['adapter-test']);
    await expect.poll(() => heard.toSorted()).toEqual(['one', 'two']);
    stop();
    await two.notices.tell(['adapter-test']);
    await expect.poll(() => heard.length).toBe(3);
    await sleep(50);
    expect(heard.toSorted()).toEqual(['one', 'one', 'two']);
  });
});

describe('a Redis that is away', () => {
  it('stops the start, without saying the password', async () => {
    const refused = await connectRedis('redis://user:hunter2@127.0.0.1:1', quiet).catch(
      (error: unknown) => String(error),
    );
    expect(refused).toContain('REDIS_URL cannot be reached');
    expect(refused).not.toContain('hunter2');
  });

  it.skipIf(url === undefined)(
    'later only loses what was kept, and is used again',
    async () => {
      // Stands between, so that the connection can be cut without stopping the server.
      const sockets = new Set<Socket>();
      const target = new URL(url ?? '');
      const through = createServer((incoming) => {
        const outgoing = connect(Number(target.port), target.hostname);
        for (const socket of [incoming, outgoing]) {
          sockets.add(socket);
          socket.on('error', () => socket.destroy());
          socket.on('close', () => {
            incoming.destroy();
            outgoing.destroy();
          });
        }
        incoming.pipe(outgoing).pipe(incoming);
      });
      const listen = async (server: Server, port: number) => {
        server.listen(port, '127.0.0.1');
        await once(server, 'listening');
        const address = server.address();
        if (address === null || typeof address === 'string') throw new Error('no TCP address');
        return address.port;
      };
      const port = await listen(through, 0);
      const lines: string[] = [];
      const redis = await connectRedis(`redis://127.0.0.1:${String(port)}/2`, (line) => {
        lines.push(line);
      });
      try {
        await redis.cache.set('kept', 'text', 60);
        through.close();
        for (const socket of sockets) socket.destroy();

        await expect.poll(() => redis.cache.get('kept')).toBeUndefined();
        const before = Date.now();
        const first = await redis.cache.version('away');
        await expect(redis.cache.version('away')).resolves.not.toBe(first);
        await redis.cache.set('other', 'text', 60);
        await redis.cache.renew(['away']);
        await redis.notices.tell(['away']);
        expect(Date.now() - before).toBeLessThan(1000);
        expect(lines.length).toBeGreaterThan(0);
        expect(lines.length).toBeLessThanOrEqual(2);

        await listen(through, port);
        await expect.poll(() => redis.cache.get('kept'), { timeout: 8000 }).toBe('text');
      } finally {
        redis.close();
        for (const socket of sockets) socket.destroy();
        through.close();
      }
    },
    15_000,
  );
});
