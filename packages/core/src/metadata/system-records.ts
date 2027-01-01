/** Reads of the system tables. */
import { check, z } from '@web-app/validation';
import type { Adapter, RecordReader, Selection } from '../database/adapter.ts';
import type { Row, TableDefinition } from '../model/definition.ts';
import { SchemaError, ValidationError } from '../model/errors.ts';
import type { Filter } from '../model/filter.ts';
import type { DefinitionCache } from './cache.ts';

const page = z.strictObject({
  limit: z.coerce.number().int().min(1).max(1000).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

export async function systemTable(adapter: Adapter, name: string): Promise<TableDefinition> {
  const loaded = await adapter.loadTable(name);
  if (loaded === undefined) throw new SchemaError(`${name} is missing; migrate first`);
  return loaded.definition;
}

export function readRows(
  reader: RecordReader,
  table: TableDefinition,
  selection: Partial<Selection> & Pick<Selection, 'limit'>,
): Promise<Row[]> {
  return reader.select(table, {
    columns: table.columns.map((c) => c.name),
    sort: [{ column: 'id', descending: false }],
    offset: 0,
    ...selection,
  });
}

/** The times of a record made now. Set here, so every database behaves alike. */
export function createdNow(): { created_at: string; updated_at: string } {
  const at = new Date().toISOString();
  return { created_at: at, updated_at: at };
}

export const changedNow = (): { updated_at: string } => ({ updated_at: new Date().toISOString() });

/** `query` is `{ limit, offset }`, checked here. */
export async function listRows(
  adapter: Adapter,
  name: string,
  column: string,
  descending: boolean,
  query: unknown,
): Promise<Row[]> {
  const parsed = check(page, query);
  if (!parsed.ok) throw new ValidationError([], 'limit is 1 to 1000, offset 0 or more');
  const table = await systemTable(adapter, name);
  return adapter.readRecords((reader) =>
    readRows(reader, table, { ...parsed.value, sort: [{ column, descending }] }),
  );
}

/** The columns a developer added to a system table. */
export const ownColumns = (table: TableDefinition) =>
  table.columns.filter((c) => !c.identity && c.is_system !== true);

export async function tableOf(
  definitions: DefinitionCache,
  name: string,
): Promise<TableDefinition> {
  const definition = await definitions.get(name);
  if (definition === undefined) throw new SchemaError(`${name} is missing; migrate first`);
  return definition;
}

export async function findOne(
  adapter: Adapter,
  table: TableDefinition,
  condition: Filter,
): Promise<Row | undefined> {
  const [row] = await adapter.readRecords((reader) =>
    reader.select(table, {
      columns: table.columns.map((c) => c.name),
      condition,
      sort: [],
      limit: 1,
      offset: 0,
    }),
  );
  return row;
}
