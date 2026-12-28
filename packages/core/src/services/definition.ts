/** Reads what has been defined, for an administrator. */
import type { Adapter } from '../database/adapter.ts';
import { SchemaError } from '../errors.ts';
import { listRows, readRows, systemTable } from '../schema/system-records.ts';
import { TABLES, type ColumnModel, type Row, type TableDefinition } from '../schema/types.ts';
import { requireAdministrator, type Caller } from '../security/access.ts';

export interface TableDescription extends TableDefinition {
  readonly description?: string;
  /** `unique`: no two records hold the same value in this column alone. */
  readonly columns: readonly (ColumnModel & { readonly unique: boolean })[];
}

export class DefinitionService {
  readonly #adapter: Adapter;

  constructor({ adapter }: { readonly adapter: Adapter }) {
    this.#adapter = adapter;
  }

  async listTables(caller: Caller, query: unknown = {}): Promise<Row[]> {
    requireAdministrator(caller);
    return listRows(this.#adapter, TABLES, 'name', false, query);
  }

  async getTable(caller: Caller, name: string): Promise<TableDescription> {
    requireAdministrator(caller);
    const loaded = await this.#adapter.loadTable(name);
    if (loaded === undefined) {
      throw new SchemaError(`${name}: no table with that name`, 'not_found');
    }
    const { definition } = loaded;
    const alone = new Set(
      definition.constraints.flatMap((c) =>
        c.kind !== 'check' && c.kind !== 'foreign_key' && c.columns.length === 1 ? c.columns : [],
      ),
    );
    const columns = definition.columns.map((c) => ({ ...c, unique: alone.has(c.name) }));
    const tables = await systemTable(this.#adapter, TABLES);
    const [record] = await this.#adapter.readRecords((reader) =>
      readRows(reader, tables, { condition: { column: 'name', op: 'eq', value: name }, limit: 1 }),
    );
    const text = record?.['description'];
    return { ...definition, columns, ...(typeof text === 'string' ? { description: text } : {}) };
  }
}
