/** What the modules add to the program before it starts. */
import { chained, type TableHooks } from '../records/hooks.ts';
import { ModelService, type ModelParts } from '../records/model.ts';
import type { WriteHooks } from '../records/write.ts';

export type ModelClass = new (parts: ModelParts) => ModelService;

export class Registry {
  readonly #models = new Map<string, ModelClass>();
  readonly #hooks = new Map<string, TableHooks[]>();

  model(table: string, type: ModelClass): void {
    if (this.#models.has(table)) throw new Error(`${table} has a model class already`);
    this.#models.set(table, type);
  }

  hooks(table: string, hooks: TableHooks): void {
    // System tables are written by their services, which run no hooks.
    if (table.startsWith('sys_')) throw new Error(`${table} takes no hooks`);
    this.#hooks.set(table, [...(this.#hooks.get(table) ?? []), hooks]);
  }

  /** `base` and the hooks registered by the time of each write. */
  writeHooks(base: WriteHooks): WriteHooks {
    return chained(base, (table) => this.#hooks.get(table) ?? []);
  }

  classFor(table: string): ModelClass {
    // The name comes from a request: only a class registered in code is ever run.
    const type = this.#models.get(table);
    return typeof type === 'function' ? type : ModelService;
  }
}
