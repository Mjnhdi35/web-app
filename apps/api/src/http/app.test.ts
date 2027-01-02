import { once } from 'node:events';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdapterError } from '@web-app/model';
import { createApp } from './app.ts';

let server: Server | undefined;

afterEach(() => {
  server?.close();
  vi.restoreAllMocks();
  lines.length = 0;
});

const adminToken = 'test-token-that-is-long-enough-0123';
const authorization = `Bearer ${adminToken}`;
const lines: string[] = [];
const options = { adminToken, log: (line: string) => void lines.push(line) };

async function serve(app = createApp(options)): Promise<string> {
  server = app.listen(0);
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('no TCP address');
  return `http://127.0.0.1:${String(address.port)}`;
}

function failingApp(error: Error) {
  return createApp(options, (app) => {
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
    ['unavailable', 503],
    ['timeout', 503],
    ['collision', 409],
  ] as const)('answers a database error of the kind %s with %i', async (kind, status) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const base = await serve(failingApp(new AdapterError(kind, 'told to the caller')));

    const response = await fetch(`${base}/fail`, { headers: { authorization } });

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: { message: 'told to the caller' } });
  });

  it('marks every answer as not to be stored or guessed at', async () => {
    const { headers } = await fetch(`${await serve()}/nope`);

    expect(headers.get('cache-control')).toBe('no-store');
    expect(headers.get('x-content-type-options')).toBe('nosniff');
  });

  it.each([
    ['GET', '/nope'],
    ['POST', '/health'],
  ])('answers %s %s with a JSON 404', async (method, path) => {
    const response = await fetch(`${await serve()}${path}`, {
      method,
      headers: { authorization },
    });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: { message: 'Not Found' } });
  });

  it('hides an unexpected error from the client and logs it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new Error('secret detail');

    const response = await fetch(`${await serve(failingApp(error))}/fail`, {
      headers: { authorization },
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: { message: 'Internal Server Error' } });
    expect(log).toHaveBeenCalledWith(error);
  });

  it('keeps the status of a client error without logging it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = Object.assign(new Error('secret detail'), { status: 413 });

    const response = await fetch(`${await serve(failingApp(error))}/fail`, {
      headers: { authorization },
    });

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: { message: 'Payload Too Large' } });
    expect(log).not.toHaveBeenCalled();
  });
});

function echoApp() {
  return createApp(options, (app) => {
    app.post('/echo', (request, response) => {
      response.json(request.body);
    });
  });
}

const post = (url: string, body: string, headers: Record<string, string> = { authorization }) =>
  fetch(`${url}/echo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body,
  });

describe('administrator token', () => {
  it.each<[string, Record<string, string>]>([
    ['no header', {}],
    ['a wrong token', { authorization: `${authorization}x` }],
    ['another scheme', { authorization: `Basic ${adminToken}` }],
  ])('answers 401 to %s, on every path', async (_case, headers) => {
    const url = await serve(echoApp());

    for (const path of ['/echo', '/nope']) {
      const response = await fetch(`${url}${path}`, { headers });
      expect(response.status).toBe(401);
      expect(response.headers.get('www-authenticate')).toBe('Bearer');
      expect(await response.json()).toEqual({ error: { message: 'Unauthorized' } });
    }
  });
});

describe('request body', () => {
  it('reads JSON', async () => {
    const response = await post(await serve(echoApp()), '{"a":1}');
    expect(await response.json()).toEqual({ a: 1 });
  });

  it.each([
    ['broken JSON', '{', 400],
    ['more than 1 MiB', JSON.stringify('a'.repeat(1024 * 1024)), 413],
  ])('refuses %s', async (_case, body, status) => {
    const response = await post(await serve(echoApp()), body);
    expect(response.status).toBe(status);
  });

  it('is not read without the token', async () => {
    const response = await post(await serve(echoApp()), '{', {});
    expect(response.status).toBe(401);
  });
});

describe('request log', () => {
  it('has the method, path and status, and no token, query or body', async () => {
    const url = await serve(echoApp());
    await fetch(`${url}/echo?email=someone@example.com`, {
      method: 'POST',
      headers: { authorization, 'content-type': 'application/json' },
      body: '{"password":"hunter2"}',
    });

    await vi.waitFor(() => {
      expect(lines).toHaveLength(1);
    });
    expect(lines[0]).toMatch(/^POST \/echo 200 \d+ms$/);
  });
});
