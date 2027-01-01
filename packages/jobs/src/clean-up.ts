/** Deletes what is over. Deleting it twice does no harm. */
import type { Adapter } from '@web-app/database';
import {
  ATTEMPTS,
  type DefinitionCache,
  JOBS,
  SESSIONS,
  tableOf,
  WRITE_KEYS,
} from '@web-app/metadata';
import { equals, type Filter } from '@web-app/model';
import { WRITE_KEY_KEPT_MS } from '@web-app/records';
import type { JobKind } from './worker.ts';

const HOUR_MS = 60 * 60 * 1000;
const DONE_KEPT_MS = 7 * 24 * HOUR_MS;

export function cleanUp(adapter: Adapter, definitions: DefinitionCache): JobKind {
  return {
    kind: 'clean_up',
    everyMs: HOUR_MS,
    async run(_job, signal) {
      const before = (column: string, ms = 0): Filter => ({
        column,
        op: 'lte',
        value: new Date(Date.now() - ms).toISOString(),
      });
      const over: readonly (readonly [string, Filter])[] = [
        [SESSIONS, before('expires_at')],
        [ATTEMPTS, before('until')],
        [WRITE_KEYS, before('created_at', WRITE_KEY_KEPT_MS)],
        // A failed job stays until somebody has looked at it.
        [JOBS, { and: [equals('state', 'done'), before('ended_at', DONE_KEPT_MS)] }],
      ];
      for (const [name, filter] of over) {
        signal.throwIfAborted();
        const table = await tableOf(definitions, name);
        await adapter.writeRecords((writer) => writer.delete(table, filter));
      }
    },
  };
}
