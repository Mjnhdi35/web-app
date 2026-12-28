/** Reads what has been defined and what has been changed, for an administrator. */
import * as z from '@web-app/zod';
import type { Adapter, RecordReader, Selection } from '../database/adapter.ts';
import { SchemaError, ValidationError } from '../errors.ts';
import {
  SCHEMA_CHANGE_STEPS,
  SCHEMA_CHANGES,
  TABLES,
  type ColumnModel,
  type Row,
  type TableDefinition,
} from '../schema/types.ts';

export interface TableDescription extends TableDefinition {
  readonly description?: string;
  /** `unique`: no two records hold the same value in this column alone. */
  readonly columns: readonly (ColumnModel & { readonly unique: boolean })[];
}

const page = z.strictObject({
  limit: z.coerce.number().int().min(1).max(1000).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

export interface Catalog {
  /** `query` is `{ limit, offset }`, checked here. */
  tables(query?: unknown): Promise<Row[]>;
  table(name: string): Promise<TableDescription>;
  changes(query?: unknown): Promise<Row[]>;
  /** A change with its steps. */
  change(id: number): Promise<Row>;
}

export function createCatalog(adapter: Adapter): Catalog {
  const system = async (name: string): Promise<TableDefinition> => {
    const loaded = await adapter.loadTable(name);
    if (loaded === undefined) throw new SchemaError(`${name} is missing; migrate first`);
    return loaded.definition;
  };

  const read = (
    reader: RecordReader,
    table: TableDefinition,
    selection: Partial<Selection> & Pick<Selection, 'limit'>,
  ) =>
    reader.select(table, {
      columns: table.columns.map((c) => c.name),
      sort: [{ column: 'id', descending: false }],
      offset: 0,
      ...selection,
    });

  const list = async (name: string, column: string, descending: boolean, query: unknown) => {
    const parsed = page.safeParse(query);
    if (!parsed.success) throw new ValidationError([], 'limit is 1 to 1000, offset 0 or more');
    const table = await system(name);
    return adapter.readRecords((reader) =>
      read(reader, table, {
        ...parsed.data,
        sort: [{ column, descending }],
      }),
    );
  };

  return {
    tables: (query = {}) => list(TABLES, 'name', false, query),

    async table(name) {
      const loaded = await adapter.loadTable(name);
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
      const tables = await system(TABLES);
      const [record] = await adapter.readRecords((reader) =>
        read(reader, tables, { condition: { column: 'name', op: 'eq', value: name }, limit: 1 }),
      );
      const text = record?.['description'];
      return {
        ...definition,
        columns,
        ...(typeof text === 'string' ? { description: text } : {}),
      };
    },

    changes: (query = {}) => list(SCHEMA_CHANGES, 'id', true, query),

    async change(id) {
      const changes = await system(SCHEMA_CHANGES);
      const steps = await system(SCHEMA_CHANGE_STEPS);
      return adapter.readRecords(async (reader) => {
        const [change] = await read(reader, changes, {
          condition: { column: 'id', op: 'eq', value: id },
          limit: 1,
        });
        if (change === undefined) throw new SchemaError('no such change', 'not_found');
        const own = await read(reader, steps, {
          condition: { column: 'change_id', op: 'eq', value: id },
          limit: 10_000,
        });
        return { ...change, steps: own };
      });
    },
  };
}
