import type { SchemaReader } from '../../database/adapter.ts';
import { CHECKS, names } from '../../metadata/system-tables.ts';
import { checkValues } from '../../model/column-types.ts';
import { SchemaError } from '../../model/errors.ts';
import { filterColumns, renameColumns, toStored, type Filter } from '../../model/filter.ts';
import { columnIn, counted, type DraftColumn, type DraftTable } from '../draft.ts';
import { fieldIds, idOf } from '../stored-fields.ts';
import { addIndex } from '../stored-indexes.ts';
import { verdict, type Kind } from './kind.ts';

function refuseRepeated(table: DraftTable, columns: readonly DraftColumn[], where: string): void {
  const [first] = columns;
  if (columns.length !== 1 || first === undefined) return;
  const unique = [...table.constraints.values()].some(
    (c) =>
      c.kind !== 'foreign_key' &&
      c.kind !== 'check' &&
      c.columns.length === 1 &&
      c.columns[0] === first,
  );
  if (unique) throw new SchemaError(`${where}: the column is unique already`);
}

/** Records whose values would be repeated, by the data or by a new column's default. */
async function requireDistinct(
  reader: SchemaReader,
  table: DraftTable,
  columns: readonly DraftColumn[],
): Promise<void> {
  if (table.origin === null) return;
  const origins = columns.flatMap((c) => c.origin ?? []);
  if (origins.length !== columns.length) {
    // A new column holds its default in every record, or nothing.
    const filled = columns.every((c) => c.origin === null && c.model.default !== null);
    const held = filled ? await reader.countRows(table.origin) : 0;
    if (held > 1) throw new SchemaError(`${counted(held - 1)} repeat a value that must be unique`);
    return;
  }
  const count = await reader.countDuplicates(table.origin, origins);
  if (count > 0) throw new SchemaError(`${counted(count)} repeat a value that must be unique`);
}

async function requirePassing(
  reader: SchemaReader,
  table: DraftTable,
  columns: readonly DraftColumn[],
  condition: Filter,
): Promise<void> {
  if (table.origin === null || columns.some((c) => c.origin === null)) return;
  const origins = new Map(columns.map((c) => [c.model.name, c.origin]));
  const present = renameColumns(condition, (name) => origins.get(name) ?? name);
  const failing = await reader.countFailing(table.origin, present);
  if (failing > 0) throw new SchemaError(`${counted(failing)} break the check`);
}

export const addConstraint: Kind<'add_constraint'> = {
  async plan(draft, change) {
    const table = await draft.existing(change.table);
    const { constraint } = change;
    const column = (name: string) => columnIn(table, change.table, name);
    const used =
      constraint.kind === 'unique' ? constraint.columns : filterColumns(constraint.condition);
    const columns = used.map(column);
    if (constraint.kind === 'unique') {
      refuseRepeated(table, columns, change.table);
      await requireDistinct(draft.reader, table, columns);
    } else {
      checkValues(constraint.condition, (name) => column(name).model);
      await requirePassing(draft.reader, table, columns, constraint.condition);
    }
    table.constraints.set(draft.nextKey(), { kind: constraint.kind, columns });
    return verdict('scan');
  },

  async apply({ writer, system }, change) {
    const tableId = await idOf(writer, change.table);
    const { constraint } = change;
    if (constraint.kind === 'unique') {
      const columns = constraint.columns.map((name) => ({ name, descending: false }));
      await addIndex(writer, system, { id: tableId, name: change.table }, columns, true);
      return [tableId];
    }
    const condition = toStored(constraint.condition, await fieldIds(writer, tableId));
    const id = await writer.insert(system(CHECKS), { table_id: tableId, condition });
    await writer.addConstraint(change.table, {
      kind: 'check',
      name: names.check(id),
      condition: renameColumns(constraint.condition, (n) => n),
    });
    return [tableId];
  },
};
