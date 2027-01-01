// Starts the built programs on free ports, as the end-to-end tests need them.
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const main = fileURLToPath(new URL('../dist/main.js', import.meta.url));
const web = fileURLToPath(new URL('../../web/', import.meta.url));
const next = createRequire(new URL('../../web/package.json', import.meta.url)).resolve(
  'next/dist/bin/next',
);

/** The installed browser: none is downloaded. */
export const channel =
  process.env['BROWSER_CHANNEL'] ?? (process.platform === 'win32' ? 'msedge' : 'chrome');

export interface Program {
  readonly url: string;
  readonly stop: () => Promise<void>;
}

export async function freePort(): Promise<number> {
  const probe = createServer().listen(0);
  await once(probe, 'listening');
  const address = probe.address();
  probe.close();
  if (address === null || typeof address === 'string') throw new Error('no TCP address');
  return address.port;
}

async function answering(server: ChildProcess, address: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      if ((await fetch(address)).ok) return;
    } catch (error) {
      if (server.exitCode !== null) throw error;
    }
    await sleep(100);
  }
  throw new Error(`${address} did not answer`);
}

async function stop(server: ChildProcess): Promise<void> {
  if (server.exitCode !== null) return;
  const closed = once(server, 'close');
  server.kill();
  await closed;
}

async function started(server: ChildProcess, url: string, path: string): Promise<Program> {
  try {
    await answering(server, `${url}${path}`);
  } catch (error) {
    await stop(server);
    throw error;
  }
  return { url, stop: () => stop(server) };
}

export interface Api extends Program {
  readonly token: string;
  /** Asks it to end by itself, and answers its exit code. */
  readonly drain: () => Promise<number | null>;
}

export async function startApi(
  databaseUrl: string,
  env: Readonly<Record<string, string>> = {},
): Promise<Api> {
  const port = String(await freePort());
  const token = randomBytes(32).toString('hex');
  const server = spawn(process.execPath, [main], {
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      PORT: port,
      ADMIN_TOKEN: token,
      AUTO_MIGRATE: 'true',
      ...env,
    },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  const drain = async () => {
    const closed = once(server, 'close');
    server.send('shutdown');
    await closed;
    return server.exitCode;
  };
  return { ...(await started(server, `http://127.0.0.1:${port}`, '/ready')), token, drain };
}

export async function startWeb(
  apiUrl: string,
  env: Readonly<Record<string, string>> = {},
  port = '',
): Promise<Program> {
  const own = port === '' ? String(await freePort()) : port;
  // `localhost`: the browser accepts a `Secure` cookie from it over http.
  const url = `http://localhost:${own}`;
  const server = spawn(process.execPath, [next, 'start', '--port', own], {
    cwd: web,
    env: { ...process.env, API_URL: apiUrl, ADMIN_URL: url, ...env },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  return started(server, url, '/admin/sign-in');
}
