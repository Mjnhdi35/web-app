// Starts the built API as a real process and checks how it behaves at runtime.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';

export async function freePort(): Promise<number> {
  const probe = createServer().listen(0);
  await once(probe, 'listening');
  const address = probe.address();
  probe.close();
  if (address === null || typeof address === 'string') throw new Error('no TCP address');
  return address.port;
}

/** Returns the problems found; an empty list means the process behaved. */
export async function smoke(nodeArgs: string[], timeoutMs = 10_000): Promise<string[]> {
  const port = await freePort();
  const child = spawn(process.execPath, nodeArgs, {
    // The API refuses to start without a token; this one dies with the process.
    env: {
      ...process.env,
      PORT: String(port),
      ADMIN_TOKEN: randomBytes(32).toString('hex'),
      // The built API reads its system tables before it listens: a migrated database is needed.
      DATABASE_URL: process.env['DATABASE_URL'] ?? 'postgres://smoke:smoke@127.0.0.1:1/smoke',
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
  const closed = once(child, 'close');

  const problems: string[] = [];
  const deadline = Date.now() + timeoutMs;
  let answer: string | undefined;
  while (answer === undefined && child.exitCode === null && Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${String(port)}/health`, {
        signal: AbortSignal.timeout(1000),
      });
      answer = `${String(response.status)} ${await response.text()}`;
    } catch {
      await sleep(100);
    }
  }

  if (answer === undefined) problems.push('no answer from GET /health');
  else if (answer !== '200 {"status":"ok"}') problems.push(`GET /health answered ${answer}`);
  if (child.exitCode !== null) problems.push(`process exited with code ${String(child.exitCode)}`);

  child.kill();
  await closed;
  if (stderr !== '') problems.push(`stderr:\n${stderr}`);
  return problems;
}

if (import.meta.main) {
  const problems = await smoke(['apps/api/dist/main.js']);
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    process.exitCode = 1;
  } else {
    console.log('Smoke check passed: the built API starts, answers /health and logs no errors.');
  }
}
