/** One table served from its model (ADR 0015). A subclass adds what only its table has. */
import { type Row, SchemaError } from '@web-app/model';
import type { Adapter, RecordId } from '@web-app/database';
import type { DefinitionCache } from '@web-app/metadata';
import type { AccessCheck, Caller } from '@web-app/access';
import { createQueries, type Page, type Queries } from './query.ts';
import type { WriteHooks } from './hooks.ts';
import type { Target, UpdateTarget } from './targets.ts';
import { createWriter, type Writer } from './write.ts';

/** The environment token and an anonymous caller are no users. */
const userOf = (caller: Caller) => (typeof caller === 'string' ? null : caller.userId);

export interface ModelDependencies {
  readonly adapter: Adapter;
  readonly definitions: DefinitionCache;
  /** An endpoint brings its own grant, so only this much is asked for. */
  readonly access: Pick<AccessCheck, 'for'>;
  readonly hooks?: WriteHooks;
}

export interface ModelParts extends ModelDependencies {
  readonly table: string;
}

export class ModelService {
  readonly table: string;
  readonly #queries: Queries;
  readonly #writer: Writer;
  readonly #access: Pick<AccessCheck, 'for'>;

  constructor({ table, adapter, definitions, access, hooks = {} }: ModelParts) {
    this.table = table;
    this.#queries = createQueries(adapter, definitions);
    this.#writer = createWriter(adapter, definitions, hooks);
    this.#access = access;
  }

  /** `query` is checked here, so it may come straight from a request. */
  async page(caller: Caller, query: unknown = {}): Promise<Page> {
    return this.#queries.find(this.table, query, this.#access.for(caller));
  }

  /** The records of a page alone. */
  async list(caller: Caller, query: unknown = {}): Promise<Row[]> {
    return (await this.page(caller, query)).records;
  }

  async get(caller: Caller, id: RecordId): Promise<Row> {
    const [record] = await this.list(caller, {
      filter: { column: 'id', op: 'eq', value: id },
    });
    if (record === undefined) throw new SchemaError('no record with that id', 'not_found');
    return record;
  }

  /** With the same `key`, what is sent again within a day is created once. */
  async create(caller: Caller, records: readonly unknown[], key?: unknown): Promise<RecordId[]> {
    const access = this.#access.for(caller);
    return this.#writer.create(this.table, records, access, userOf(caller), key);
  }

  async update(caller: Caller, target: UpdateTarget, values: unknown): Promise<RecordId[]> {
    const access = this.#access.for(caller);
    return this.#writer.update(this.table, target, values, access, userOf(caller));
  }

  async delete(caller: Caller, target: Target): Promise<RecordId[]> {
    return this.#writer.delete(this.table, target, this.#access.for(caller));
  }
}
