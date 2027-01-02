import { once } from 'node:events';
import type { Server } from 'node:http';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { ChangeStreams, type ChangeStreamsOptions } from './change-streams.ts';

describe('ChangeStreams', () => {
  const ends: (() => void)[] = [];
  afterEach(() => {
    for (const end of ends.splice(0)) end();
  });

  async function start(options: Partial<ChangeStreamsOptions> = {}) {
    const streams = new ChangeStreams({
      shownBy: (tables) => Promise.resolve(tables.filter((table) => table !== 'secret')),
      log: () => undefined,
      ...options,
    });
    const app = express();
    app.get('/changes', streams.route);
    const server: Server = app.listen(0);
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('no TCP address');
    ends.push(() => {
      streams.close();
      server.closeAllConnections();
      server.close();
    });
    return { streams, server, url: `http://127.0.0.1:${String(address.port)}/changes` };
  }

  /** Collects what the stream says. */
  async function listen(url: string) {
    const response = await fetch(url);
    const heard = { text: '', ended: false, status: response.status };
    const decoder = new TextDecoder();
    void (async () => {
      for await (const part of response.body ?? []) heard.text += decoder.decode(part);
      heard.ended = true;
    })();
    await expect.poll(() => heard.text).not.toBe('');
    return heard;
  }

  it('names the public endpoints to everybody who listens, and no other', async () => {
    const { streams, url } = await start();
    const [one, two] = [await listen(url), await listen(url)];
    await streams.tell(['secret', 'posts']);
    for (const heard of [one, two]) {
      await expect.poll(() => heard.text).toContain('data: {"endpoint":"posts"}\n\n');
      expect(heard.text).not.toContain('secret');
    }
  });

  it('looks up once what changes many times meanwhile', async () => {
    const asked: string[][] = [];
    const held = Promise.withResolvers<undefined>();
    const { streams, url } = await start({
      shownBy: async (tables) => {
        asked.push([...tables]);
        await held.promise;
        return tables;
      },
    });
    await listen(url);
    const first = streams.tell(['a']);
    for (let time = 0; time < 100; time += 1) await streams.tell(['b', 'c']);
    held.resolve(undefined);
    await first;
    expect(asked).toEqual([['a'], ['b', 'c']]);
  });

  it('asks nothing when nobody listens', async () => {
    const { streams } = await start({ shownBy: () => Promise.reject(new Error('asked')) });
    await expect(streams.tell(['a'])).resolves.toBeUndefined();
  });

  it('goes on after a lookup that failed', async () => {
    let failing = true;
    const lines: string[] = [];
    const { streams, url } = await start({
      shownBy: (tables) => (failing ? Promise.reject(new Error('away')) : Promise.resolve(tables)),
      log: (line) => void lines.push(line),
    });
    const heard = await listen(url);
    await streams.tell(['a']);
    failing = false;
    await streams.tell(['b']);
    expect(lines).toEqual(['changes: away']);
    await expect.poll(() => heard.text).toContain('"b"');
  });

  it('refuses one stream too many, and every one once it is closed', async () => {
    const { streams, url } = await start({ most: 1 });
    const heard = await listen(url);
    expect((await fetch(url)).status).toBe(503);
    streams.close();
    await expect.poll(() => heard.ended).toBe(true);
    expect((await fetch(url)).status).toBe(503);
  });

  it('writes now and then, so that the connection stays open', async () => {
    const { url } = await start({ keepOpenMs: 20 });
    const heard = await listen(url);
    await expect.poll(() => heard.text.length).toBeGreaterThan(9);
  });
});
