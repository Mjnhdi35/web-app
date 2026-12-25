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

const NAME = /^[a-z][a-z0-9_]{0,62}$/;

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function rowsOf(data: unknown, table: string): Row[] {
  const rows = isRow(data) ? data[table] : undefined;
  if (!Array.isArray(rows) || !rows.every(isRow)) {
    throw new Error(`${table}: expected a list of records`);
  }
  return rows;
}

function nameOf(row: Row, table: string): string {
  const name = row['name'];
  if (typeof name !== 'string' || !NAME.test(name)) {
    throw new Error(`${table}: invalid name ${JSON.stringify(name)}`);
  }
  return name;
}

function fits(type: ColumnType, value: unknown): boolean {
  switch (type) {
    case 'identity':
    case 'integer':
      return Number.isInteger(value);
    case 'string':
    case 'text':
      return typeof value === 'string';
    case 'boolean':
      return typeof value === 'boolean';
  }
}

export function columnOf(record: Row, tableNames: ReadonlyMap<unknown, unknown>): ColumnModel {
  const name = nameOf(record, COLUMNS);
  const type = columnTypes.find((candidate) => candidate === record['type']);
  if (type === undefined) throw new Error(`${name}: unknown type`);
  const nullable = record['nullable'];
  if (typeof nullable !== 'boolean') throw new Error(`${name}: nullable must be a boolean`);
  const target = record['references_table_id'] ?? null;
  const references = target === null ? null : tableNames.get(target);
  if (references !== null && typeof references !== 'string')
    throw new Error(`${name}: reference to a missing table`);
  return { name, type, nullable, references };
}

function checkRow(table: TableModel, row: Row): void {
  for (const key of Object.keys(row)) {
    if (!table.columns.some((column) => column.name === key)) {
      throw new Error(`${table.name}.${key}: unknown key`);
    }
  }
  for (const column of table.columns) {
    const value = row[column.name] ?? null;
    if (value === null ? !column.nullable : !fits(column.type, value)) {
      throw new Error(`${table.name}.${column.name}: invalid value ${JSON.stringify(value)}`);
    }
  }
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
    for (const row of table.rows) checkRow(table, row);
  }
  return tables;
}
