import { once } from 'node:events';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './app.ts';

let server: Server | undefined;

afterEach(() => {
  server?.close();
  vi.restoreAllMocks();
});

async function serve(app = createApp()): Promise<string> {
  server = app.listen(0);
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('no TCP address');
  return `http://127.0.0.1:${String(address.port)}`;
}

function failingApp(error: Error) {
  return createApp((app) => {
    app.get('/fail', () => {
      throw error;
    });
  });
}

describe('GET /health', () => {
  it('reports that the process is up', async () => {
    const response = await fetch(`${await serve()}/health`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });
});

describe('errors', () => {
  it.each([
    ['GET', '/nope'],
    ['POST', '/health'],
  ])('answers %s %s with a JSON 404', async (method, path) => {
    const response = await fetch(`${await serve()}${path}`, { method });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: { message: 'Not Found' } });
  });

  it('hides an unexpected error from the client and logs it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new Error('secret detail');

    const response = await fetch(`${await serve(failingApp(error))}/fail`);

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: { message: 'Internal Server Error' } });
    expect(log).toHaveBeenCalledWith(error);
  });

  it('keeps the status of a client error without logging it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = Object.assign(new Error('secret detail'), { status: 413 });

    const response = await fetch(`${await serve(failingApp(error))}/fail`);

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: { message: 'Payload Too Large' } });
    expect(log).not.toHaveBeenCalled();
  });
});
