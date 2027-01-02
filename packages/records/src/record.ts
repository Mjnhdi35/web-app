/** The records of any table, each through the model class of its table. */
import type { Row } from '@web-app/model';
import type { RecordId } from '@web-app/database';
import type { Caller } from '@web-app/access';
import type { ModelDependencies, ModelService } from './model.ts';
import type { Page } from './query.ts';
import { Registry } from './registry.ts';
import type { Target, UpdateTarget } from './targets.ts';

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

  async create(
    caller: Caller,
    table: string,
    records: readonly unknown[],
    key?: unknown,
  ): Promise<RecordId[]> {
    return this.#model(table).create(caller, records, key);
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
