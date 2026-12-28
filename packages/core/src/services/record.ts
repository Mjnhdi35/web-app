/** The records of the developer's tables, within what the caller may do. */
import type { Adapter } from '../database/adapter.ts';
import { SchemaError } from '../errors.ts';
import { createQueries, type Queries } from '../records/query.ts';
import { createWriter, type Target, type WriteHooks, type Writer } from '../records/write.ts';
import type { DefinitionCache } from '../schema/cache.ts';
import type { Row } from '../schema/types.ts';
import type { AccessCheck } from '../security/access-check.ts';
import type { Caller } from '../security/access.ts';

export interface RecordDependencies {
  readonly adapter: Adapter;
  readonly definitions: DefinitionCache;
  readonly access: AccessCheck;
  readonly hooks?: WriteHooks;
}

export class RecordService {
  readonly #queries: Queries;
  readonly #writer: Writer;
  readonly #access: AccessCheck;

  constructor({ adapter, definitions, access, hooks = {} }: RecordDependencies) {
    this.#queries = createQueries(adapter, definitions);
    this.#writer = createWriter(adapter, definitions, hooks);
    this.#access = access;
  }

  /** `query` is checked here, so it may come straight from a request. */
  async list(caller: Caller, table: string, query: unknown = {}): Promise<Row[]> {
    return this.#queries.find(table, query, this.#access.for(caller));
  }

  async get(caller: Caller, table: string, id: number): Promise<Row> {
    const [record] = await this.list(caller, table, {
      filter: { column: 'id', op: 'eq', value: id },
    });
    if (record === undefined) throw new SchemaError('no record with that id', 'not_found');
    return record;
  }

  async create(caller: Caller, table: string, records: readonly unknown[]): Promise<number[]> {
    return this.#writer.create(table, records, this.#access.for(caller));
  }

  async update(caller: Caller, table: string, target: Target, values: unknown): Promise<number[]> {
    return this.#writer.update(table, target, values, this.#access.for(caller));
  }

  async delete(caller: Caller, table: string, target: Target): Promise<number[]> {
    return this.#writer.delete(table, target, this.#access.for(caller));
  }
}
