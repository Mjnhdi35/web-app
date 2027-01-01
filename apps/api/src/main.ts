import { setTimeout as sleep } from 'node:timers/promises';
import { Gateway } from '@web-app/gateway';
import { createPostgresAdapter } from '@web-app/adapter-postgres';
import { createApp } from './http/app.ts';
import {
  readAutoMigrate,
  readConfig,
  readCorsOrigins,
  readDatabaseLimits,
  readDatabaseUrl,
  readDrainSeconds,
  readSessionDays,
  readTrustedProxies,
  readWebUrl,
} from './config.ts';
import { addApiRoutes } from './routes/api.ts';
import { createServices } from './services.ts';
import { Readiness } from './http/readiness.ts';
import { shutdown } from './http/shutdown.ts';

// Docker waits 10 seconds after SIGTERM before it kills the process.
const SHUTDOWN_TIMEOUT_MS = 8000;
const SIGNALS = ['SIGTERM', 'SIGINT'] as const;

const { port, adminToken } = readConfig(process.env);
const drainMs = readDrainSeconds(process.env) * 1000;

// Several processes may write to one log.
const log = (line: string) => {
  console.log(`api ${String(process.pid)} ${line}`);
};

const adapter = createPostgresAdapter(
  readDatabaseUrl(process.env),
  readDatabaseLimits(process.env),
);
const services = createServices(adapter, {
  sessionDays: readSessionDays(process.env),
  autoMigrate: readAutoMigrate(process.env),
  log,
});
const webUrl = readWebUrl(process.env);
const gateway = webUrl === undefined ? undefined : new Gateway({ webUrl });
const readiness = new Readiness(() => adapter.tableVersion('sys_tables'));
const app = createApp(
  {
    adminToken,
    log,
    readiness,
    gateway,
    auth: services.auth,
    endpoints: services.endpoints,
    corsOrigins: readCorsOrigins(process.env),
    trustedProxies: readTrustedProxies(process.env),
  },
  addApiRoutes(services),
);

// A failed start has already closed the adapter; the process manager decides about a retry.
await services.start().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

const server = app.listen(port, (error) => {
  if (error) throw error;
  log(`API listening on port ${String(port)}`);
});

if (gateway !== undefined) {
  server.on('upgrade', (request, socket, head) => {
    const address = request.socket.remoteAddress ?? '';
    gateway.upgrade(request, socket, head, { address, protocol: 'http' });
  });
}

async function stop(signal: string): Promise<void> {
  // A second signal then gets the default behaviour and ends the process at once.
  for (const name of SIGNALS) process.removeListener(name, onSignal);
  process.removeListener('message', onMessage);
  log(`${signal} received, shutting down`);
  readiness.stop();
  await sleep(drainMs);
  if (!(await shutdown(server, SHUTDOWN_TIMEOUT_MS))) {
    console.error('Shutdown timed out; open connections were cut');
    process.exitCode = 1;
  }
  await services.close();
  // The channel to a parent would keep the process alive.
  if (process.connected) process.disconnect?.();
}

function onSignal(signal: NodeJS.Signals): void {
  void stop(signal);
}

/** Windows has no signal to stop a program with; process managers send this word instead. */
function onMessage(message: unknown): void {
  if (message === 'shutdown') void stop('shutdown');
}

for (const name of SIGNALS) process.on(name, onSignal);
process.on('message', onMessage);
