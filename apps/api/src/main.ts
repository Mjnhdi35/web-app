import { createPostgresAdapter } from '@web-app/adapter-postgres';
import { createApp } from './http/app.ts';
import {
  readAutoMigrate,
  readConfig,
  readCorsOrigins,
  readDatabaseLimits,
  readDatabaseUrl,
  readSessionDays,
  readTrustedProxies,
} from './config.ts';
import { addApiRoutes } from './routes/api.ts';
import { createServices } from './services.ts';
import { shutdown } from './http/shutdown.ts';

// Docker waits 10 seconds after SIGTERM before it kills the process.
const SHUTDOWN_TIMEOUT_MS = 8000;
const SIGNALS = ['SIGTERM', 'SIGINT'] as const;

const { port, adminToken } = readConfig(process.env);

const adapter = createPostgresAdapter(
  readDatabaseUrl(process.env),
  readDatabaseLimits(process.env),
);
const services = createServices(adapter, {
  sessionDays: readSessionDays(process.env),
  autoMigrate: readAutoMigrate(process.env),
  log: console.log,
});
const app = createApp(
  {
    adminToken,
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
  console.log(`API listening on port ${String(port)}`);
});

async function stop(signal: NodeJS.Signals): Promise<void> {
  // A second signal then gets the default behaviour and ends the process at once.
  for (const name of SIGNALS) process.removeListener(name, onSignal);
  console.log(`${signal} received, shutting down`);
  if (!(await shutdown(server, SHUTDOWN_TIMEOUT_MS))) {
    console.error('Shutdown timed out; open connections were cut');
    process.exitCode = 1;
  }
  await services.close();
}

function onSignal(signal: NodeJS.Signals): void {
  void stop(signal);
}

for (const name of SIGNALS) process.on(name, onSignal);
