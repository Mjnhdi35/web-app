/**
 * Times the reads of requirement N7 in the engine and the database, without HTTP. It fills
 * a database of its own and drops it. `pnpm run benchmark` uses one million records.
 */
import { createPostgresAdapter } from '@web-app/adapter-postgres';
import { createScratchDatabase } from '@web-app/adapter-postgres/testing';
import { administrator } from '@web-app/core';
import { performance } from 'node:perf_hooks';
import { readDatabaseUrl } from '../config.ts';
import { createServices } from '../services.ts';

const LIMIT_MS = 50;
const RUNS = 100;
const BATCH = 1000;
const GROUPS = 1000;

const rows = Number(process.argv[2] ?? 1_000_000);
if (!Number.isInteger(rows) || rows < 1) throw new Error('the number of records must be positive');

const scratch = await createScratchDatabase(readDatabaseUrl(process.env));
const services = createServices(createPostgresAdapter(scratch.url), {
  autoMigrate: true,
  sessionDays: 1,
  log: () => undefined,
});
try {
  await services.start();
  const plan = await services.changes.plan(administrator, [
    {
      kind: 'create_table',
      table: 'item',
      columns: [
        { name: 'group_id', type: 'integer', nullable: false },
        { name: 'label', type: 'string', length: 40, nullable: false },
      ],
    },
    { kind: 'add_index', table: 'item', columns: [{ name: 'group_id' }] },
  ]);
  await services.changes.apply(administrator, plan);

  const filling = performance.now();
  for (let start = 0; start < rows; start += BATCH) {
    const records = Array.from({ length: Math.min(BATCH, rows - start) }, (_, index) => ({
      group_id: (start + index) % GROUPS,
      label: `item ${String(start + index)}`,
    }));
    await services.records.create(administrator, 'item', records);
  }
  const seconds = ((performance.now() - filling) / 1000).toFixed(1);
  console.log(`${String(rows)} records written in ${seconds} s`);

  const reads: [string, (run: number) => object][] = [
    ['page sorted by an indexed field', () => ({ sort: [{ field: 'group_id' }] })],
    [
      'page filtered by an indexed field',
      (run) => ({ filter: { column: 'group_id', op: 'eq', value: run % GROUPS } }),
    ],
    [
      'one record by id',
      (run) => ({ filter: { column: 'id', op: 'eq', value: (run % rows) + 1 } }),
    ],
  ];
  for (const [name, query] of reads) {
    const times: number[] = [];
    for (let run = 0; run < RUNS; run += 1) {
      const before = performance.now();
      await services.records.list(administrator, 'item', query(run));
      times.push(performance.now() - before);
    }
    times.sort((a, b) => a - b);
    const at = (share: number) => times[Math.ceil(share * RUNS) - 1] ?? Number.NaN;
    const [median, high] = [at(0.5), at(0.95)];
    console.log(`${name}: p50 ${median.toFixed(1)} ms, p95 ${high.toFixed(1)} ms`);
    if (high > LIMIT_MS) {
      console.log(`  over the limit of ${String(LIMIT_MS)} ms`);
      process.exitCode = 1;
    }
  }
} finally {
  await services.close();
  await scratch.drop();
}
