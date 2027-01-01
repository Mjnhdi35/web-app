/** What several kinds of change ask of the data and of the system tables. */
import {
  ENDPOINT_METHODS,
  ENDPOINTS,
  FIELDS,
  PERMISSIONS,
  TABLES,
  USERS,
} from '../metadata/system-tables.ts';
import type { ColumnModel } from '../model/definition.ts';
import { SchemaError } from '../model/errors.ts';
import { storedColumnIds } from '../model/filter.ts';
import { columnIn, type Draft, type DraftColumn, type DraftTable } from './draft.ts';
import type { Change } from './requests.ts';

/** The system tables a developer may add columns to. */
const takesColumns = new Set([USERS, TABLES, FIELDS]);

/** The core adds records to these tables with only the columns it knows. */
export function requireFillable(table: string, model: ColumnModel): void {
  if (takesColumns.has(table) && !model.is_nullable && model.default === null) {
    throw new SchemaError(`${table}.${model.name}: must be nullable or have a default`);
  }
}

/** The record writer sets these, and the tables that take own columns are not written by it. */
export function refuseAutomatic(table: string, model: ColumnModel): void {
  if (takesColumns.has(table) && model.auto !== undefined) {
    const refused = table === USERS ? 'users take' : `${table} takes`;
    throw new SchemaError(`${table}.${model.name}: ${refused} no automatic field`);
  }
}

/** Removing or retyping it would change which records a role reaches. */
export async function requireUnfiltered(
  { reader }: Draft,
  table: DraftTable,
  column: DraftColumn,
  where: string,
): Promise<void> {
  if (table.origin === null || column.origin === null) return;
  const [own] = await reader.find(TABLES, { name: table.origin });
  const tableId = Number(own?.['id']);
  const [record] = await reader.find(FIELDS, { table_id: tableId, name: column.origin });
  const permissions = await reader.find(PERMISSIONS, { table_id: tableId });
  if (permissions.some((p) => storedColumnIds(p['filter']).includes(record?.['id']))) {
    throw new SchemaError(`${where}: a permission filters on the column; change it first`);
  }
  for (const endpoint of await reader.find(ENDPOINTS, { table_id: tableId })) {
    const id = Number(endpoint['id']);
    const methods = await reader.find(ENDPOINT_METHODS, { endpoint_id: id });
    if (methods.some((m) => storedColumnIds(m['filter']).includes(record?.['id']))) {
      throw new SchemaError(`${where}: an endpoint filters on the column; change it first`);
    }
  }
}

/** Of the system tables only some take columns, and only their own are changed. */
async function requireOwnColumn(
  draft: Draft,
  change: Exclude<Change, { kind: 'create_table' }>,
): Promise<void> {
  const refused = new SchemaError(`${change.table}: system tables cannot be changed`);
  if (!takesColumns.has(change.table)) throw refused;
  if (change.kind === 'add_column') return;
  const onColumn =
    change.kind === 'rename_column' ||
    change.kind === 'alter_column' ||
    change.kind === 'delete_column' ||
    change.kind === 'describe';
  if (!onColumn || change.column === undefined) throw refused;
  const { model } = columnIn(await draft.existing(change.table), change.table, change.column);
  if (model.identity || model.is_system === true) {
    throw new SchemaError(`${change.table}.${model.name}: a system column cannot be changed`);
  }
}

/** The table a change reaches besides its own. */
function otherTable(change: Change): string | undefined {
  if (change.kind === 'add_relation') return change.target;
  return change.kind === 'add_many_to_many' ? change.through : undefined;
}

export async function protectSystemTables(draft: Draft, change: Change): Promise<void> {
  if (change.kind !== 'create_table' && change.table.startsWith('sys_')) {
    await requireOwnColumn(draft, change);
  }
  // A foreign key into a system table could cascade or block where no preview counts it.
  const other = otherTable(change);
  if (other?.startsWith('sys_')) {
    throw new SchemaError(`${other}: relations cannot reach system tables`);
  }
}
