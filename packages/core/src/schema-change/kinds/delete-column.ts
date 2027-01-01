import { FIELDS } from '../../metadata/system-tables.ts';
import { SchemaError } from '../../model/errors.ts';
import { changeable } from '../draft.ts';
import { requireUnfiltered } from '../rules.ts';
import { clearDisplayField, idOf } from '../stored-fields.ts';
import { verdict, type Kind } from './kind.ts';

export const deleteColumn: Kind<'delete_column'> = {
  async plan(draft, change) {
    const table = await draft.existing(change.table);
    const column = changeable(table, change.table, change.column);
    const where = `${change.table}.${change.column}`;
    const users = [...table.constraints.values(), ...table.indexes.values()];
    if (users.some(({ columns }) => columns.includes(column))) {
      throw new SchemaError(`${where}: a constraint or index uses the column; drop it first`);
    }
    await requireUnfiltered(draft, table, column, where);
    const lost =
      table.origin === null || column.origin === null
        ? 0
        : await draft.reader.countRows(table.origin, column.origin);
    table.columns.delete(change.column);
    return verdict('instant', lost, true);
  },

  async apply({ writer, system }, change) {
    const tableId = await idOf(writer, change.table);
    await clearDisplayField(writer, system, tableId, change.column);
    await writer.dropColumn(change.table, change.column);
    // Its place in permissions go with the record.
    await writer.remove(FIELDS, { table_id: tableId, name: change.column });
    return [tableId];
  },
};
