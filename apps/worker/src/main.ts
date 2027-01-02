/** Does the jobs, beside the API (ADR 0034). As many of these may run as are needed. */
import { createPostgresAdapter } from '@web-app/adapter-postgres';
import { createWorker } from '@web-app/jobs';
import { createDefinitionCache } from '@web-app/metadata';
import { logAs, onStop, readDatabaseLimits, readDatabaseUrl } from '@web-app/program';

// Docker waits 10 seconds after SIGTERM before it kills the process.
const SHUTDOWN_TIMEOUT_MS = 8000;

const log = logAs('worker');
const adapter = createPostgresAdapter(
  readDatabaseUrl(process.env),
  readDatabaseLimits(process.env),
);

const pending = await adapter.pendingMigrations().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
if (pending.length > 0) {
  // The API or `db:migrate` does that; two programs would only wait for each other.
  console.error(`the database lacks ${pending.join(', ')}; run db:migrate`);
  process.exit(1);
}

const worker = createWorker(adapter, createDefinitionCache(adapter), log);
worker.start();
log('worker started');

onStop(async (reason) => {
  log(`${reason} received, shutting down`);
  if (!(await worker.stop(SHUTDOWN_TIMEOUT_MS))) {
    log('jobs were left unfinished; they run again in a minute');
  }
  await adapter.close();
});
