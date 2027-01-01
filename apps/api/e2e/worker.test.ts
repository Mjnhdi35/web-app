// The program `worker`, and a job that outlives the worker that began it (ADR 0034).
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { createScratchDatabase } from '@web-app/adapter-postgres/testing';
import { createPostgresAdapter } from '@web-app/adapter-postgres';
import { JobQueue } from '@web-app/jobs';
import { createDefinitionCache } from '@web-app/metadata';
import { createClient } from '@web-app/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApi, type Api } from './programs.ts';

const url = process.env['DATABASE_URL'];
const built = fileURLToPath(new URL('../../worker/dist/main.js', import.meta.url));
const stuck = fileURLToPath(new URL('./stuck-worker.ts', import.meta.url));

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('worker', () => {
  let database: { url: string; drop: () => Promise<void> };
  let api: Api;
  const begun: ChildProcess[] = [];

  const begin = (file: string, databaseUrl = database.url) => {
    const child = spawn(process.execPath, [file], {
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    begun.push(child);
    return child;
  };

  beforeAll(async () => {
    database = await createScratchDatabase(url ?? '');
    api = await startApi(database.url, { WORKER: 'apart' });
  });
  afterAll(async () => {
    for (const child of begun) if (child.exitCode === null) child.kill();
    await api.stop();
    await database.drop();
  });

  it('ends a job whose worker was killed in the middle of it', async () => {
    const adapter = createPostgresAdapter(database.url);
    const queue = new JobQueue({ adapter, definitions: createDefinitionCache(adapter) });
    const add = await queue.adder();
    const id = await adapter.writeRecords((writer) => add(writer, { kind: 'clean_up' }));
    await adapter.close();
    const client = createClient({ baseUrl: api.url, token: api.token });
    const job = () => client.records.get('sys_jobs', id);

    const first = begin(stuck);
    await once(first, 'message');
    await expect(job()).resolves.toMatchObject({ state: 'running', attempts: 1 });
    const gone = once(first, 'close');
    first.kill('SIGKILL');
    await gone;
    await expect(job()).resolves.toMatchObject({ state: 'running' });

    const second = begin(built);
    await expect
      .poll(async () => (await job())['state'], { timeout: 15_000, interval: 200 })
      .toBe('done');
    await expect(job()).resolves.toMatchObject({ attempts: 2 });
    // Only what failed is given another try.
    await expect(client.jobs.retry(id)).rejects.toMatchObject({ status: 409 });
    const closed = once(second, 'close');
    second.send('shutdown');
    await closed;
    expect(second.exitCode).toBe(0);
  });

  it('refuses a database that lacks a migration', async () => {
    const empty = await createScratchDatabase(url ?? '');
    const child = begin(built, empty.url);
    let said = '';
    child.stderr?.on('data', (chunk: Buffer) => (said += chunk.toString()));
    await once(child, 'close');
    expect(child.exitCode).toBe(1);
    expect(said).toContain('run db:migrate');
    await empty.drop();
  });
});
