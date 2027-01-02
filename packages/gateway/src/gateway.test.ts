import { once } from 'node:events';
import {
  createServer,
  request,
  type Server,
  type ServerResponse,
  type IncomingMessage,
} from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, describe, expect, it } from 'vitest';
import { Gateway, ownerOf } from './gateway.ts';

const open: Server[] = [];

async function listen(server: Server): Promise<string> {
  open.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('no TCP address');
  return `http://127.0.0.1:${String(address.port)}`;
}

/** A gateway in front of a web app that answers as told. */
async function inFrontOf(answer: (request: IncomingMessage, response: ServerResponse) => void) {
  const webUrl = await listen(createServer(answer));
  return before(new Gateway({ webUrl, silenceMs: 200 }));
}

const origin = { address: '203.0.113.7', protocol: 'https' };

function before(gateway: Gateway): Promise<string> {
  const server = createServer(
    (incoming, response) => void gateway.pass(incoming, response, origin),
  );
  server.on('upgrade', (incoming, socket, head) => {
    gateway.upgrade(incoming, socket, head, origin);
  });
  return listen(server);
}

afterEach(() => {
  for (const server of open.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});

describe('ownerOf', () => {
  it.each([
    ['/api/posts', 'api'],
    ['/system/data/x?limit=1', 'api'],
    ['/health', 'api'],
    ['/ready?x', 'api'],
    ['/openapi.json', 'api'],
    ['/changes', 'api'],
    ['/%73ystem/data', 'api'],
    ['//system/data', 'api'],
    ['/SYSTEM', 'api'],
    ['/%zz', 'api'],
    ['/', 'web'],
    ['/admin/api/system/data', 'web'],
    ['/apiary', 'web'],
  ])('gives %s to the %s', (path, owner) => {
    expect(ownerOf(path)).toBe(owner);
  });
});

describe('Gateway', () => {
  it('passes the request and the answer on, with their bodies', async () => {
    const url = await inFrontOf((incoming, response) => {
      response.writeHead(201, {
        'content-type': 'text/plain',
        'x-from': 'web',
        'set-cookie': ['a=1', 'b=2'],
      });
      response.write(`${incoming.method ?? ''} ${incoming.url ?? ''} `);
      incoming.pipe(response);
    });
    const answer = await fetch(`${url}/admin?a=b%20c`, { method: 'POST', body: 'text' });
    expect(answer.status).toBe(201);
    expect(answer.headers.get('x-from')).toBe('web');
    expect(answer.headers.getSetCookie()).toEqual(['a=1', 'b=2']);
    await expect(answer.text()).resolves.toBe('POST /admin?a=b%20c text');
  });

  it('says itself where a request comes from, and keeps what is of one connection', async () => {
    let seen: IncomingMessage['headers'] = {};
    const url = await inFrontOf((incoming, response) => {
      seen = incoming.headers;
      response.end();
    });
    const sent = request(url, {
      headers: {
        host: 'shop.test',
        'x-forwarded-for': '6.6.6.6',
        'x-forwarded-host': 'evil.test',
        'x-real-ip': '6.6.6.6',
        forwarded: 'for=6.6.6.6',
        connection: 'close, x-private',
        'x-private': 'secret',
        cookie: 'a=1',
      },
    });
    sent.end();
    await once(sent, 'response');
    expect(seen).toMatchObject({
      host: 'shop.test',
      cookie: 'a=1',
      'x-forwarded-for': '203.0.113.7',
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'shop.test',
    });
    expect(JSON.stringify(seen)).not.toMatch(/6\.6\.6\.6|evil|secret/);
  });

  it('refuses what it has passed on already', async () => {
    // Two gateways that point at each other, as two wrong settings would make them.
    const first = createServer();
    const firstUrl = await listen(first);
    const secondUrl = await before(new Gateway({ webUrl: firstUrl }));
    const back = new Gateway({ webUrl: secondUrl });
    first.on('request', (incoming, response) => void back.pass(incoming, response, origin));
    await expect(fetch(firstUrl)).resolves.toMatchObject({ status: 508 });
  });

  it('streams an answer as it comes', async () => {
    const url = await inFrontOf((_incoming, response) => {
      response.write('first');
      setTimeout(() => response.end('last'), 100);
    });
    const reader = (await fetch(url)).body?.getReader();
    const first = await reader?.read();
    expect(Buffer.from(first?.value ?? []).toString()).toBe('first');
    await reader?.cancel();
  });

  it('answers 504 for a silent web app and 502 for one that is away', async () => {
    const silent = await inFrontOf(() => undefined);
    await expect(fetch(silent)).resolves.toMatchObject({ status: 504 });
    const away = await before(new Gateway({ webUrl: 'http://127.0.0.1:1' }));
    await expect(fetch(away)).resolves.toMatchObject({ status: 502 });
  });

  it('cuts an answer that breaks off, so that it does not look whole', async () => {
    const url = await inFrontOf((_incoming, response) => {
      response.write('half');
      setTimeout(() => response.destroy(), 50);
    });
    await expect(fetch(url).then((answer) => answer.text())).rejects.toThrow();
  });

  it('stops asking when the visitor has gone', async () => {
    let left = false;
    const url = await inFrontOf((_incoming, response) => {
      response.write('x');
      response.once('close', () => (left = true));
    });
    const gone = new AbortController();
    await fetch(url, { signal: gone.signal });
    gone.abort();
    await expect.poll(() => left).toBe(true);
  });

  it('joins a WebSocket, and refuses one for the API', async () => {
    const web = createServer();
    web.on('upgrade', (_incoming, socket) => {
      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\nconnection: upgrade\r\nupgrade: echo\r\n\r\n',
      );
      socket.pipe(socket);
    });
    const url = await before(new Gateway({ webUrl: await listen(web) }));
    const ask = (path: string) => {
      const sent = request(`${url}${path}`, {
        headers: { connection: 'upgrade', upgrade: 'echo' },
      });
      sent.end();
      return sent;
    };
    const joined = ask('/_next/hmr');
    const socket = await new Promise<import('node:stream').Duplex>((resolve, reject) => {
      joined.once('upgrade', (_answer, other) => {
        resolve(other);
      });
      joined.once('error', reject);
    });
    socket.write('hello');
    const echo = await new Promise((resolve) => {
      socket.once('data', resolve);
    });
    expect(String(echo)).toBe('hello');
    socket.destroy();
    await expect(once(ask('/system/x'), 'upgrade')).rejects.toThrow();
    await sleep(10);
  });
});
