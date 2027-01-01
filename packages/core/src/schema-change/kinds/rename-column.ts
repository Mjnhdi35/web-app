import { FIELDS } from '../../metadata/system-tables.ts';
import { changeable, requireFreeName } from '../draft.ts';
import { idOf } from '../stored-fields.ts';
import { dependents } from '../stored-relations.ts';
import { verdict, type Kind } from './kind.ts';

export const renameColumn: Kind<'rename_column'> = {
  async plan(draft, change) {
    const table = await draft.existing(change.table);
    const column = changeable(table, change.table, change.column);
    requireFreeName(table, change.table, change.to);
    table.columns.delete(change.column);
    column.model = { ...column.model, name: change.to };
    table.columns.set(change.to, column);
    return verdict();
  },

  async apply({ writer, system }, change) {
    const tableId = await idOf(writer, change.table);
    await writer.renameColumn(change.table, change.column, change.to);
    await writer.update(
      system(FIELDS),
      { table_id: tableId, name: change.column },
      { name: change.to },
    );
    return [tableId, ...(await dependents(writer, tableId))];
  },
};
