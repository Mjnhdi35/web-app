/** The records of any table, each through the model class of its table. */
import type { RecordId } from '../database/adapter.ts';
import { Registry } from '../kernel/registry.ts';
import type { ModelDependencies, ModelService } from '../records/model.ts';
import type { Page } from '../records/query.ts';
import type { Target, UpdateTarget } from '../records/write.ts';
import type { Row } from '../schema/types.ts';
import type { Caller } from '../security/access.ts';

export interface RecordDependencies extends ModelDependencies {
  readonly registry?: Registry;
}

export class RecordService {
  readonly #dependencies: ModelDependencies;
  readonly #registry: Registry;

  // Taken one by one: the container gives an object that builds whatever is read from it.
  constructor({
    adapter,
    definitions,
    access,
    hooks = {},
    registry = new Registry(),
  }: RecordDependencies) {
    this.#dependencies = { adapter, definitions, access, hooks: registry.writeHooks(hooks) };
    this.#registry = registry;
  }

  async page(caller: Caller, table: string, query: unknown = {}): Promise<Page> {
    return this.#model(table).page(caller, query);
  }

  /** `query` is checked further in, so it may come straight from a request. */
  async list(caller: Caller, table: string, query: unknown = {}): Promise<Row[]> {
    return this.#model(table).list(caller, query);
  }

  async get(caller: Caller, table: string, id: RecordId): Promise<Row> {
    return this.#model(table).get(caller, id);
  }

  async create(caller: Caller, table: string, records: readonly unknown[]): Promise<RecordId[]> {
    return this.#model(table).create(caller, records);
  }

  async update(
    caller: Caller,
    table: string,
    target: UpdateTarget,
    values: unknown,
  ): Promise<RecordId[]> {
    return this.#model(table).update(caller, target, values);
  }

  async delete(caller: Caller, table: string, target: Target): Promise<RecordId[]> {
    return this.#model(table).delete(caller, target);
  }

  // Made for each call: table names come from requests, so instances are not kept.
  #model(table: string): ModelService {
    const Model = this.#registry.classFor(table);
    return new Model({ ...this.#dependencies, table });
  }
}
