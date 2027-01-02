// A worker whose only job never ends, for the test that kills it.
import { createPostgresAdapter } from '@web-app/adapter-postgres';
import { JobQueue, Worker } from '@web-app/jobs';
import { createDefinitionCache } from '@web-app/metadata';

const adapter = createPostgresAdapter(process.env['DATABASE_URL'] ?? '');
const queue = new JobQueue({ adapter, definitions: createDefinitionCache(adapter) });
const run = () =>
  new Promise<void>(() => {
    process.send?.('running');
  });
new Worker({ queue, kinds: [{ kind: 'clean_up', run }], log: console.log, holdMs: 3000 }).start();
