/**
 * Times the reads of requirement N7 in the engine and the database, without HTTP. It fills
 * a database of its own and drops it. `pnpm run benchmark` uses one million records.
 */
import { createPostgresAdapter } from '@web-app/adapter-postgres';
import { createScratchDatabase } from '@web-app/adapter-postgres/testing';
import { administrator } from '@web-app/access';
import { performance } from 'node:perf_hooks';
import { readDatabaseUrl } from '@web-app/program';
import { createServices } from '../services.ts';

const LIMIT_MS = 50;
const RUNS = 100;
const BATCH = 1000;
const GROUPS = 1000;
const TAGS = 100;
const WRITE_RUNS = 20;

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
        { name: 'group_id', type: 'integer', is_nullable: false },
        { name: 'label', type: 'string', length: 40, is_nullable: false },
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

  // A key names a place in an order and knows nothing of the filter that found it.
  const lateKey = async (column: string, from: number) => {
    const { next } = await services.records.page(administrator, 'item', {
      filter: { column, op: 'gte', value: from },
      sort: [{ field: column }],
      limit: 1,
      after: null,
    });
    return next;
  };
  const lateId = await lateKey('id', Math.max(1, rows - 200));
  const lateGroup = await lateKey('group_id', Math.min(GROUPS, rows) - 1);

  const reads: [string, (run: number) => object][] = [
    ['one of the last pages', () => ({ after: lateId, sort: [{ field: 'id' }] })],
    [
      'one of the last pages sorted by an indexed field',
      () => ({ after: lateGroup, sort: [{ field: 'group_id' }] }),
    ],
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
  const relations = await services.changes.plan(administrator, [
    {
      kind: 'create_table',
      table: 'tag',
      columns: [{ name: 'label', type: 'string', length: 40, is_nullable: false }],
    },
    {
      kind: 'create_table',
      table: 'item_tag',
      columns: [
        { name: 'item_id', type: 'integer', is_nullable: false },
        { name: 'tag_id', type: 'integer', is_nullable: false },
      ],
    },
    { kind: 'add_relation', table: 'item_tag', column: 'item_id', target: 'item', name: 'item' },
    { kind: 'add_relation', table: 'item_tag', column: 'tag_id', target: 'tag', name: 'tag' },
    {
      kind: 'add_many_to_many',
      table: 'item',
      name: 'tags',
      through: 'item_tag',
      column: 'item_id',
      targetColumn: 'tag_id',
    },
  ]);
  await services.changes.apply(administrator, relations);
  const tags = await services.records.create(
    administrator,
    'tag',
    Array.from({ length: TAGS }, (_, index) => ({ label: `tag ${String(index)}` })),
  );
  const linked = Math.min(BATCH, rows);
  await services.records.create(
    administrator,
    'item_tag',
    Array.from({ length: linked }, (_, index) => ({
      item_id: index + 1,
      tag_id: tags[index % TAGS],
    })),
  );

  /** Has no limit of its own: N7 is about reads of one page. */
  const time = async (name: string, runs: number, work: (run: number) => Promise<unknown>) => {
    const times: number[] = [];
    for (let run = 0; run < runs; run += 1) {
      const before = performance.now();
      await work(run);
      times.push(performance.now() - before);
    }
    times.sort((a, b) => a - b);
    const at = (share: number) => times[Math.ceil(share * runs) - 1] ?? Number.NaN;
    console.log(`${name}: p50 ${at(0.5).toFixed(1)} ms, p95 ${at(0.95).toFixed(1)} ms`);
    return at(0.95);
  };

  await time(`${String(linked)} records with their many-to-many relation`, RUNS, () =>
    services.records.list(administrator, 'item', { limit: linked, include: { tags: {} } }),
  );

  for (const [name, query] of reads) {
    const high = await time(name, RUNS, (run) =>
      services.records.list(administrator, 'item', query(run)),
    );
    if (high > LIMIT_MS) {
      console.log(`  over the limit of ${String(LIMIT_MS)} ms`);
      process.exitCode = 1;
    }
  }

  // Last, so that the reads above see the number of records asked for.
  await time(`write of ${String(BATCH)} records`, WRITE_RUNS, (run) =>
    services.records.create(
      administrator,
      'item',
      Array.from({ length: BATCH }, (_, index) => ({
        group_id: index % GROUPS,
        label: `run ${String(run)} item ${String(index)}`,
      })),
    ),
  );
} finally {
  await services.close();
  await scratch.drop();
}
