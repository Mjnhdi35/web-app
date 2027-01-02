/** Passes what the API does not answer on to the web app, so that one address serves both. */
import {
  type IncomingHttpHeaders,
  type IncomingMessage,
  request,
  type ServerResponse,
} from 'node:http';
import type { Duplex } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/** Set on everything that is passed on: what comes back with it would go in a circle. */
const PASSED = 'x-webapp-gateway';

const api = new Set(['api', 'system', 'changes', 'health', 'ready', 'openapi.json']);

/** Which part answers a path, as ADR 0032 divides them. */
export function ownerOf(path: string): 'api' | 'web' {
  const [first = ''] = path.replace(/^\/+/, '').split(/[/?#]/);
  let name: string;
  try {
    name = decodeURIComponent(first).toLowerCase();
  } catch {
    return 'api';
  }
  return api.has(name) ? 'api' : 'web';
}

/** Where a request comes from, as far as the caller of the gateway believes it. */
export interface Origin {
  readonly address: string;
  readonly protocol: string;
}

export interface GatewayOptions {
  /** The address of the web app. Only a setting may choose it. */
  readonly webUrl: string;
  /** How long the web app may be silent. */
  readonly silenceMs?: number;
}

// These speak of one connection, not of the message (RFC 9110, section 7.6.1).
const ofConnection = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
];

function withoutConnection(headers: IncomingHttpHeaders): IncomingHttpHeaders {
  const named = (headers.connection ?? '').split(',').map((name) => name.trim().toLowerCase());
  const dropped = new Set([...ofConnection, ...named]);
  return Object.fromEntries(Object.entries(headers).filter(([name]) => !dropped.has(name)));
}

/** What a stranger says about where they come from is replaced, never added to. */
function onward(headers: IncomingHttpHeaders, { address, protocol }: Origin): IncomingHttpHeaders {
  const kept = Object.entries(withoutConnection(headers)).filter(
    ([name]) => name !== 'forwarded' && !name.startsWith('x-forwarded-') && name !== 'x-real-ip',
  );
  return {
    ...Object.fromEntries(kept),
    'x-forwarded-for': address,
    'x-forwarded-proto': protocol,
    ...(headers.host === undefined ? {} : { 'x-forwarded-host': headers.host }),
    [PASSED]: '1',
  };
}

function refuse(response: ServerResponse, status: number, message: string): void {
  if (response.headersSent) {
    // The answer was begun, so only a cut tells the client that it is not whole.
    response.destroy();
    return;
  }
  response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  response.end(JSON.stringify({ error: { message } }));
}

class Silence extends Error {}

export class Gateway {
  readonly #target: URL;
  readonly #silenceMs: number;

  constructor({ webUrl, silenceMs = 30_000 }: GatewayOptions) {
    this.#target = new URL(webUrl);
    this.#silenceMs = silenceMs;
  }

  #open(incoming: IncomingMessage, headers: IncomingHttpHeaders) {
    const { hostname, port } = this.#target;
    return request({
      // An address of IPv6 stands in brackets in a URL, and without them here.
      hostname: hostname.replace(/^\[|\]$/g, ''),
      port: port === '' ? 80 : port,
      method: incoming.method,
      path: incoming.url,
      headers,
    });
  }

  /** Streams both ways; nothing is collected. */
  async pass(incoming: IncomingMessage, response: ServerResponse, origin: Origin): Promise<void> {
    if (incoming.headers[PASSED] !== undefined) {
      refuse(response, 508, 'the gateway was sent its own request; check WEB_URL');
      return;
    }
    const headers = onward(incoming.headers, origin);
    // Without a length the body comes in parts, which the next connection has to say again.
    if (incoming.headers['transfer-encoding'] !== undefined) {
      headers['transfer-encoding'] = 'chunked';
    }
    const outgoing = this.#open(incoming, headers);
    outgoing.setTimeout(this.#silenceMs, () => {
      outgoing.destroy(new Silence());
    });
    // Whoever has gone away needs no answer.
    response.once('close', () => {
      if (!response.writableFinished) outgoing.destroy();
    });
    const answered = new Promise<IncomingMessage>((resolve, reject) => {
      outgoing.once('response', resolve);
      // Stays: an error after the answer has begun must not end the process.
      outgoing.on('error', reject);
    });
    incoming.pipe(outgoing);
    try {
      const answer = await answered;
      response.writeHead(answer.statusCode ?? 502, withoutConnection(answer.headers));
      await pipeline(answer, response);
    } catch (error) {
      incoming.unpipe(outgoing);
      refuse(response, error instanceof Silence ? 504 : 502, 'the web app did not answer');
    }
  }

  /** A WebSocket, which the development server of the web app uses. */
  upgrade(incoming: IncomingMessage, socket: Duplex, head: Buffer, origin: Origin): void {
    const end = () => {
      socket.destroy();
    };
    socket.on('error', end);
    if (incoming.headers[PASSED] !== undefined || ownerOf(incoming.url ?? '') === 'api') {
      end();
      return;
    }
    const outgoing = this.#open(incoming, {
      ...onward(incoming.headers, origin),
      connection: 'upgrade',
      upgrade: incoming.headers.upgrade,
    });
    socket.once('close', () => outgoing.destroy());
    outgoing.on('error', end);
    // Anything but a switch is no WebSocket.
    outgoing.once('response', end);
    outgoing.once('upgrade', (answer, other, rest) => {
      const lines = ['HTTP/1.1 101 Switching Protocols'];
      for (let at = 0; at < answer.rawHeaders.length; at += 2) {
        lines.push(`${answer.rawHeaders[at] ?? ''}: ${answer.rawHeaders[at + 1] ?? ''}`);
      }
      socket.write(`${lines.join('\r\n')}\r\n\r\n`);
      if (rest.length > 0) socket.write(rest);
      if (head.length > 0) other.write(head);
      other.on('error', end);
      other.once('close', end);
      socket.once('close', () => other.destroy());
      other.pipe(socket).pipe(other);
    });
    outgoing.end();
  }
}
