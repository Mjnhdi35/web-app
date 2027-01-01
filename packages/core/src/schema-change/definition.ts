/** Reads what has been defined, for an administrator. */
import { sysField, sysTable } from '@web-app/validation';
import { type Caller, requireAdministrator } from '../access/access.ts';
import type { Adapter } from '../database/adapter.ts';
import { listRows, readRows, systemTable } from '../metadata/system-records.ts';
import { FIELDS, TABLES } from '../metadata/system-tables.ts';
import type { ColumnModel, Row, TableDefinition } from '../model/definition.ts';
import { SchemaError } from '../model/errors.ts';

export interface TableDescription extends TableDefinition {
  readonly description?: string;
  /** The name people see. */
  readonly label?: string;
  /** The column whose value names a record to people. */
  readonly displayColumn?: string;
  /** `is_unique`: no two records hold the same value in this column alone. */
  readonly columns: readonly (ColumnModel & { readonly is_unique: boolean })[];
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

  async #columnName(fieldId: number): Promise<string | undefined> {
    const [field] = await this.#adapter.readSchema((reader) =>
      reader.find(FIELDS, { id: fieldId }),
    );
    return field === undefined ? undefined : sysField.parse(field).name;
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
    const columns = definition.columns.map((c) => ({ ...c, is_unique: alone.has(c.name) }));
    const tables = await systemTable(this.#adapter, TABLES);
    const [record] = await this.#adapter.readRecords((reader) =>
      readRows(reader, tables, { condition: { column: 'name', op: 'eq', value: name }, limit: 1 }),
    );
    const stored = sysTable.parse(record);
    const display =
      typeof stored.display_field_id === 'number'
        ? await this.#columnName(stored.display_field_id)
        : undefined;
    return {
      ...definition,
      columns,
      ...(typeof stored.description === 'string' ? { description: stored.description } : {}),
      ...(typeof stored.label === 'string' ? { label: stored.label } : {}),
      ...(display === undefined ? {} : { displayColumn: display }),
    };
  }
}
