import { once } from 'node:events';
import { createServer, type RequestListener } from 'node:http';
import { describe, expect, it } from 'vitest';
import { shutdown } from './shutdown.ts';

async function serve(listener: RequestListener) {
  const server = createServer(listener).listen(0);
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('no TCP address');
  return { server, url: `http://127.0.0.1:${String(address.port)}` };
}

describe('shutdown', () => {
  it('lets a request in progress finish and refuses new ones', async () => {
    let finish = (): void => undefined;
    const { server, url } = await serve((_request, response) => {
      finish = () => response.end('done');
    });
    const pending = fetch(url);
    await once(server, 'request');

    const closed = shutdown(server, 2000);
    await expect(fetch(url)).rejects.toThrow();
    finish();

    expect(await (await pending).text()).toBe('done');
    expect(await closed).toBe(true);
  });

  it('cuts a request that outlives the time limit', async () => {
    const { server, url } = await serve(() => undefined);
    const pending = expect(fetch(url)).rejects.toThrow();
    await once(server, 'request');

    expect(await shutdown(server, 50)).toBe(false);
    await pending;
  });
});
