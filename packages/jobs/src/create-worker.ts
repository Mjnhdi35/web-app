import type { Adapter } from '@web-app/database';
import type { DefinitionCache } from '@web-app/metadata';
import { cleanUp } from './clean-up.ts';
import { JobQueue } from './queue.ts';
import { Worker } from './worker.ts';

/** The worker with every kind of job of this installation, in the API or beside it. */
export function createWorker(
  adapter: Adapter,
  definitions: DefinitionCache,
  log: (line: string) => void,
): Worker {
  return new Worker({
    queue: new JobQueue({ adapter, definitions }),
    kinds: [cleanUp(adapter, definitions)],
    log,
  });
}
