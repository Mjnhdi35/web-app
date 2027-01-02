import { setTimeout as sleep } from 'node:timers/promises';
import { logAs, onStop, readDatabaseLimits, readDatabaseUrl } from '@web-app/program';
import { Gateway } from '@web-app/gateway';
import { createPostgresAdapter } from '@web-app/adapter-postgres';
import { connectRedis } from '@web-app/adapter-redis';
import { MemoryCache } from '@web-app/cache';
import { createApp } from './http/app.ts';
import {
  readAutoMigrate,
  readCacheSeconds,
  readConfig,
  readCorsOrigins,
  readDrainSeconds,
  readRedisUrl,
  readSessionDays,
  readTrustedProxies,
  readWebUrl,
  readWorker,
} from './config.ts';
import { addApiRoutes } from './routes/api.ts';
import { createServices } from './services.ts';
import { ChangeStreams } from './http/change-streams.ts';
import { Readiness } from './http/readiness.ts';
import { shutdown } from './http/shutdown.ts';

// Docker waits 10 seconds after SIGTERM before it kills the process.
const SHUTDOWN_TIMEOUT_MS = 8000;

const { port, adminToken } = readConfig(process.env);
const drainMs = readDrainSeconds(process.env) * 1000;

const log = logAs('api');

const adapter = createPostgresAdapter(
  readDatabaseUrl(process.env),
  readDatabaseLimits(process.env),
);
const seconds = readCacheSeconds(process.env);
const redisUrl = readRedisUrl(process.env);

const fail = (error: unknown): never => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
};
const redis = redisUrl === undefined ? undefined : await connectRedis(redisUrl, log).catch(fail);
const services = createServices(adapter, {
  sessionDays: readSessionDays(process.env),
  autoMigrate: readAutoMigrate(process.env),
  log,
  keeping: seconds === 0 ? undefined : { cache: redis?.cache ?? new MemoryCache(), seconds },
  notices: redis?.notices,
});
const webUrl = readWebUrl(process.env);
const gateway = webUrl === undefined ? undefined : new Gateway({ webUrl });
const readiness = new Readiness(() => adapter.revision());
const changes = new ChangeStreams({
  shownBy: (tables) => services.endpoints.shownBy(tables),
  log,
});
services.notices.listen((tables) => void changes.tell(tables));
const app = createApp(
  {
    adminToken,
    log,
    readiness,
    changes,
    gateway,
    auth: services.auth,
    endpoints: services.endpoints,
    corsOrigins: readCorsOrigins(process.env),
    trustedProxies: readTrustedProxies(process.env),
  },
  addApiRoutes(services),
);

// A failed start has already closed the adapter; the process manager decides about a retry.
await services.start().catch(fail);

const worker = readWorker(process.env) === 'inside' ? services.worker(log) : undefined;
worker?.start();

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

onStop(async (reason) => {
  log(`${reason} received, shutting down`);
  readiness.stop();
  await sleep(drainMs);
  changes.close();
  const [answered, worked] = await Promise.all([
    shutdown(server, SHUTDOWN_TIMEOUT_MS),
    worker?.stop(SHUTDOWN_TIMEOUT_MS) ?? true,
  ]);
  if (!answered) {
    console.error('Shutdown timed out; open connections were cut');
    process.exitCode = 1;
  }
  if (!worked) log('jobs were left unfinished; they run again in a minute');
  await services.close();
  redis?.close();
});
