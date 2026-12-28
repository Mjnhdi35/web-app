import { createPostgresAdapter } from '@web-app/adapter-postgres';
import { createApp } from './http/app.ts';
import { readConfig, readDatabaseUrl, readSessionDays } from './config.ts';
import { addApiRoutes } from './routes/api.ts';
import { createServices } from './services.ts';
import { shutdown } from './http/shutdown.ts';

// Docker waits 10 seconds after SIGTERM before it kills the process.
const SHUTDOWN_TIMEOUT_MS = 8000;
const SIGNALS = ['SIGTERM', 'SIGINT'] as const;

const { port, adminToken } = readConfig(process.env);

// Connects when first used, so the server answers /health while the database is away.
const adapter = createPostgresAdapter(readDatabaseUrl(process.env));
const services = createServices(adapter, { sessionDays: readSessionDays(process.env) });
const app = createApp({ adminToken, auth: services.auth }, addApiRoutes(services));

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
