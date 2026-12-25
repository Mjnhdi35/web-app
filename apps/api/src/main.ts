import { createApp } from './app.ts';
import { readConfig } from './config.ts';
import { shutdown } from './shutdown.ts';

// Docker waits 10 seconds after SIGTERM before it kills the process.
const SHUTDOWN_TIMEOUT_MS = 8000;
const SIGNALS = ['SIGTERM', 'SIGINT'] as const;

const { port, adminToken } = readConfig(process.env);

const server = createApp({ adminToken }).listen(port, (error) => {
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
}

function onSignal(signal: NodeJS.Signals): void {
  void stop(signal);
}

for (const name of SIGNALS) process.on(name, onSignal);
