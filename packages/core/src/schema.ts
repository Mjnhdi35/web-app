import * as z from 'zod';

/** The only fixed knowledge about the system tables: two names, the record keys and the types. */
export const TABLES = 'sys_tables';
export const COLUMNS = 'sys_columns';

export const columnTypes = ['identity', 'integer', 'string', 'text', 'boolean'] as const;
export type ColumnType = (typeof columnTypes)[number];

export type Row = Readonly<Record<string, unknown>>;

export interface ColumnModel {
  readonly name: string;
  readonly type: ColumnType;
  readonly nullable: boolean;
  readonly references: string | null;
}

export interface TableDefinition {
  readonly name: string;
  readonly columns: readonly ColumnModel[];
}

export interface TableModel extends TableDefinition {
  readonly rows: readonly Row[];
}

const nameSchema = z.string().regex(/^[a-z][a-z0-9_]{0,62}$/);
const namedRecord = z.object({ name: nameSchema });
const records = z.array(z.record(z.string(), z.unknown()));

const columnRecord = z.object({
  type: z.enum(columnTypes, { error: 'unknown type' }),
  nullable: z.boolean({ error: 'nullable must be a boolean' }),
  references_table_id: z.unknown(),
});

/** Parses, or throws an error that names what was wrong and where. */
function parse<T>(schema: z.ZodType<T>, value: unknown, where: string): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const problems = result.error.issues.map(
    (issue) => `${[where, ...issue.path.map(String)].join('.')}: ${issue.message}`,
  );
  throw new Error(problems.join('; '));
}

function rowsOf(data: unknown, table: string): Row[] {
  const source = parse(z.record(z.string(), z.unknown()), data, 'definitions');
  return parse(records, source[table], table);
}

function nameOf(row: Row, table: string): string {
  return parse(namedRecord, row, table).name;
}

export function columnOf(record: Row, tableNames: ReadonlyMap<unknown, unknown>): ColumnModel {
  const name = nameOf(record, COLUMNS);
  const { type, nullable, references_table_id: target } = parse(columnRecord, record, name);
  const references = (target ?? null) === null ? null : tableNames.get(target);
  if (references !== null && typeof references !== 'string')
    throw new Error(`${name}: reference to a missing table`);
  return { name, type, nullable, references };
}

const valueSchemas: Record<ColumnType, z.ZodType> = {
  identity: z.int(),
  integer: z.int(),
  string: z.string(),
  text: z.string(),
  boolean: z.boolean(),
};

/** The shape a record of this table must have: its columns and nothing else. */
function recordSchema(table: TableDefinition): z.ZodType {
  const shape = table.columns.map((column) => {
    const value = valueSchemas[column.type];
    return [column.name, column.nullable ? value.nullish() : value] as const;
  });
  return z.strictObject(Object.fromEntries(shape), {
    error: (issue) =>
      issue.code === 'unrecognized_keys' ? `unknown key ${issue.keys.join(', ')}` : undefined,
  });
}

/** Builds the tables from their own records, then checks every record against the result. */
export function parseSchema(input: unknown): TableModel[] {
  const tableRows = rowsOf(input, TABLES);
  const tableNames = new Map(tableRows.map((row) => [row['id'], nameOf(row, TABLES)]));
  const columnRows = rowsOf(input, COLUMNS);
  const tables = tableRows.map((row) => ({
    name: nameOf(row, TABLES),
    columns: columnRows
      .filter((column) => column['table_id'] === row['id'])
      .map((column) => columnOf(column, tableNames)),
    rows: rowsOf(input, nameOf(row, TABLES)),
  }));
  for (const table of tables) {
    const schema = recordSchema(table);
    for (const row of table.rows) parse(schema, row, table.name);
  }
  return tables;
}
