import { createSandbox, createScratchDatabase } from '@web-app/adapter-postgres/testing';
import { createPostgresAdapter } from '@web-app/adapter-postgres';
import { administrator, anonymous } from '@web-app/access';
import type { Adapter } from '@web-app/database';
import { type HeldJob, JobQueue, type JobKind, MAX_ATTEMPTS, Worker } from '@web-app/jobs';
import { createDefinitionCache, JOBS } from '@web-app/metadata';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createServices } from '../services.ts';

const url = process.env['DATABASE_URL'];
const kinds = ['mail'];
const HOLD = 60_000;
const quiet: (line: string) => void = () => undefined;

// Needs a real PostgreSQL: its row locks decide who gets a job.
describe.skipIf(url === undefined)('JobQueue', () => {
  let adapter: Adapter;
  let discard: () => Promise<void>;
  let queue: JobQueue;
  let now: Date;

  beforeEach(async () => {
    ({ adapter, discard } = await createSandbox(url ?? ''));
    now = new Date('2027-01-02T10:00:00.000Z');
    const definitions = createDefinitionCache(adapter);
    queue = new JobQueue({ adapter, definitions, now: () => now });
  });
  afterEach(() => discard());

  const later = (ms: number) => {
    now = new Date(now.getTime() + ms);
  };
  const add = async (dueAt?: Date) => {
    const insert = await queue.adder();
    const job = { kind: 'mail', input: { to: 'a' }, ...(dueAt && { dueAt }) };
    return adapter.writeRecords((writer) => insert(writer, job));
  };
  const take = async (): Promise<HeldJob> => {
    const job = await queue.take(kinds, HOLD);
    if (job === undefined) throw new Error('there was no job');
    return job;
  };
  const stored = async () => {
    const services = createServices(adapter);
    return services.records.list(administrator, JOBS);
  };

  it('hands out the job that has been due for longest, and no later or unknown one', async () => {
    const second = await add(new Date('2027-01-02T09:30:00Z'));
    const first = await add(new Date('2027-01-02T09:00:00Z'));
    await add(new Date('2027-01-02T10:00:01Z'));
    await expect(queue.take(['other'], HOLD)).resolves.toBeUndefined();
    await expect(take()).resolves.toMatchObject({ id: first, attempt: 1, input: { to: 'a' } });
    await expect(take()).resolves.toMatchObject({ id: second });
    await expect(queue.take(kinds, HOLD)).resolves.toBeUndefined();
  });

  it('leaves no job behind when the change is undone', async () => {
    const insert = await queue.adder();
    await expect(
      adapter.writeRecords(async (writer) => {
        await insert(writer, { kind: 'mail' });
        throw new Error('undone');
      }),
    ).rejects.toThrow('undone');
    await expect(stored()).resolves.toEqual([]);
  });

  it('gives a job to another worker when the first says nothing, and then only heeds that one', async () => {
    const id = await add();
    const dead = await take();
    later(HOLD);
    const next = await take();
    expect(next).toMatchObject({ id, attempt: 2 });
    await expect(queue.done(dead)).resolves.toBe(false);
    await expect(queue.extend(dead, HOLD)).resolves.toBeUndefined();
    await expect(queue.failed(dead, new Error('late'))).resolves.toBe(false);
    await expect(queue.done(next)).resolves.toBe(true);
    await expect(stored()).resolves.toMatchObject([{ state: 'done', last_error: null }]);
  });

  it('keeps a job whose worker goes on extending it', async () => {
    await add();
    const job = await take();
    later(HOLD - 1);
    const extended = await queue.extend(job, HOLD);
    later(HOLD - 1);
    await expect(queue.take(kinds, HOLD)).resolves.toBeUndefined();
    expect(extended).toBeDefined();
    if (extended !== undefined) await expect(queue.done(extended)).resolves.toBe(true);
  });

  it('tries a failed job again after a pause, and gives up after the last attempt', async () => {
    const id = await add();
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const job = await take();
      expect(job.attempt).toBe(attempt);
      await queue.failed(job, new Error('no answer'));
      await expect(queue.take(kinds, HOLD)).resolves.toBeUndefined();
      later(HOLD * 60);
    }
    await expect(stored()).resolves.toMatchObject([{ state: 'failed', last_error: 'no answer' }]);

    await expect(queue.retry(anonymous, id)).rejects.toMatchObject({ code: 'forbidden' });
    await queue.retry(administrator, id);
    await expect(take()).resolves.toMatchObject({ id, attempt: 1 });
    await expect(queue.retry(administrator, id)).rejects.toMatchObject({ code: 'conflict' });
  });

  it('gives up a job that takes its worker down every time', async () => {
    await add();
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      await take();
      later(HOLD);
    }
    await expect(queue.take(kinds, HOLD)).resolves.toBeUndefined();
    await expect(stored()).resolves.toMatchObject([{ state: 'failed', due_at: null }]);
  });
});

/** Making and dropping a database waits for the disk. */
const HOOK_TIMEOUT = 30_000;

describe.skipIf(url === undefined)('Worker', () => {
  let database: { url: string; drop: () => Promise<void> };
  const adapters: Adapter[] = [];

  beforeAll(async () => {
    database = await createScratchDatabase(url ?? '');
    const adapter = createPostgresAdapter(database.url);
    await adapter.migrate();
    adapters.push(adapter, createPostgresAdapter(database.url));
  }, HOOK_TIMEOUT);
  afterAll(async () => {
    for (const adapter of adapters) await adapter.close();
    await database.drop();
  }, HOOK_TIMEOUT);

  const queues = () =>
    adapters.map(
      (adapter) => new JobQueue({ adapter, definitions: createDefinitionCache(adapter) }),
    );
  const start = (queue: JobQueue, kind: JobKind, holdMs?: number, log = quiet) => {
    const worker = new Worker({
      queue,
      kinds: [kind],
      log,
      idleMs: 20,
      ...(holdMs === undefined ? {} : { holdMs }),
    });
    worker.start();
    return worker;
  };
  const addTo = async (queue: JobQueue | undefined, kind: string, count = 1) => {
    const insert = await queue?.adder();
    await adapters[0]?.writeRecords(async (writer) => {
      for (let at = 0; at < count; at += 1) await insert?.(writer, { kind });
    });
  };

  it('does each of many jobs once, with two workers taking them', async () => {
    const both = queues();
    await addTo(both[0], 'many', 60);
    const seen: number[] = [];
    const kind = {
      kind: 'many',
      run: (job: HeldJob) => Promise.resolve(void seen.push(job.id)),
    };
    const workers = both.map((queue) => start(queue, kind));
    await expect.poll(() => seen.length, { timeout: 10_000 }).toBe(60);
    await Promise.all(workers.map((worker) => worker.stop(5000)));
    expect(new Set(seen).size).toBe(60);
  });

  it('adds a repeating job once for all workers', async () => {
    let runs = 0;
    const kind = {
      kind: 'hourly',
      everyMs: 365 * 24 * 3_600_000,
      run: () => Promise.resolve(void (runs += 1)),
    };
    const workers = queues().map((queue) => start(queue, kind));
    await expect.poll(() => runs, { timeout: 5000 }).toBe(1);
    await Promise.all(workers.map((worker) => worker.stop(5000)));
    expect(runs).toBe(1);
  });

  it('holds on to a job that takes longer than one hold', async () => {
    const both = queues();
    await addTo(both[0], 'long');
    let runs = 0;
    const kind = {
      kind: 'long',
      run: async () => {
        runs += 1;
        await new Promise((resolve) => setTimeout(resolve, 2400));
      },
    };
    // Extended every half second, so a busy machine may be a whole second late.
    const workers = both.map((queue) => start(queue, kind, 1500));
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await Promise.all(workers.map((worker) => worker.stop(5000)));
    expect(runs).toBe(1);
  });

  it('ends a job at its limit, and says so when it stops with one unfinished', async () => {
    const [queue] = queues();
    if (queue === undefined) throw new Error('no queue');
    await addTo(queue, 'slow');
    const lines: string[] = [];
    let aborted = false;
    const slow = {
      kind: 'slow',
      limitMs: 50,
      run: (_job: HeldJob, signal: AbortSignal) =>
        new Promise<void>(() => {
          signal.addEventListener('abort', () => (aborted = true));
        }),
    };
    const worker = start(queue, slow, undefined, (line) => void lines.push(line));
    await expect.poll(() => lines.join()).toContain('attempt 1 failed: the job took too long');
    expect(aborted).toBe(true);
    await expect(worker.stop(5000)).resolves.toBe(true);

    await addTo(queue, 'endless');
    let begun = false;
    const endless = start(queue, {
      kind: 'endless',
      limitMs: 1500,
      run: () => new Promise<void>(() => (begun = true)),
    });
    await expect.poll(() => begun).toBe(true);
    await expect(endless.stop(50)).resolves.toBe(false);
    await endless.stop(5000);
  });
});
