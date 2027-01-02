/** Lets a create that was sent twice, because its answer was lost, happen once. */
import { createHash } from 'node:crypto';
import { sysWriteKey, z } from '@web-app/validation';
import {
  AdapterError,
  equals,
  type Filter,
  parse,
  SchemaError,
  type TableDefinition,
} from '@web-app/model';
import type { Adapter, RecordId, RecordWriter } from '@web-app/database';
import { type DefinitionCache, findOne, tableOf, WRITE_KEYS } from '@web-app/metadata';

/** A key is forgotten after this time. */
export const WRITE_KEY_KEPT_MS = 24 * 60 * 60 * 1000;
const writeKey = z.string().min(8).max(200);

export interface Repeatable {
  /** Chosen by the caller, new for each thing to be created. */
  readonly key: unknown;
  readonly actor: number | null;
  readonly table: string;
  readonly records: readonly unknown[];
}

const digest = (...parts: readonly unknown[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex');

class AlreadyWritten extends Error {}

/** Answers the ids of the first time when the same was written within a day. */
export async function once(
  adapter: Adapter,
  definitions: DefinitionCache,
  { key, actor, table, records }: Repeatable,
  write: (writer: RecordWriter) => Promise<RecordId[]>,
): Promise<RecordId[]> {
  if (key === undefined) return adapter.writeRecords(write);
  const given = parse(writeKey, key, 'an idempotency key of 8 to 200 characters');
  const keys = await tableOf(definitions, WRITE_KEYS);
  // Of the caller and the table too: a key of somebody else answers nothing.
  const mine = equals('key_digest', digest(actor, table, given));
  const request = digest(records);
  const before = await written(adapter, keys, mine, request);
  if (before !== undefined) return before;
  try {
    return await adapter.writeRecords(async (writer) => {
      const now = Date.now();
      const old = new Date(now - WRITE_KEY_KEPT_MS).toISOString();
      await writer.delete(keys, { column: 'created_at', op: 'lte', value: old });
      await reserve(writer, keys, {
        key_digest: digest(actor, table, given),
        request_digest: request,
        record_ids: [],
        created_at: new Date(now).toISOString(),
      });
      const ids = await write(writer);
      await writer.update(keys, mine, { record_ids: ids });
      return ids;
    });
  } catch (error) {
    if (!(error instanceof AlreadyWritten)) throw error;
    const first = await written(adapter, keys, mine, request);
    if (first === undefined)
      throw new SchemaError('the same is being written; try again', 'conflict');
    return first;
  }
}

/** Waits for a write with the same key that has not ended, and gives way to it. */
async function reserve(
  writer: RecordWriter,
  keys: TableDefinition,
  row: Readonly<Record<string, unknown>>,
): Promise<void> {
  try {
    await writer.insert(keys, row);
  } catch (error) {
    if (error instanceof AdapterError && error.kind === 'duplicate_value')
      throw new AlreadyWritten();
    throw error;
  }
}

async function written(
  adapter: Adapter,
  keys: TableDefinition,
  mine: Filter,
  request: string,
): Promise<RecordId[] | undefined> {
  const row = await findOne(adapter, keys, mine);
  if (row === undefined) return undefined;
  const found = sysWriteKey.parse(row);
  if (new Date(found.created_at).getTime() <= Date.now() - WRITE_KEY_KEPT_MS) return undefined;
  if (found.request_digest !== request) {
    throw new SchemaError('the idempotency key was used for something else', 'conflict');
  }
  return found.record_ids;
}
