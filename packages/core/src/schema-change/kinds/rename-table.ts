import { TABLES } from '../../metadata/system-tables.ts';
import { idOf } from '../stored-fields.ts';
import { dependents } from '../stored-relations.ts';
import { verdict, type Kind } from './kind.ts';

export const renameTable: Kind<'rename_table'> = {
  async plan(draft, change) {
    const table = await draft.existing(change.table);
    await draft.requireFree(change.to);
    draft.tables.set(change.to, table);
    draft.tables.set(change.table, null);
    return verdict();
  },

  async apply({ writer, system }, change) {
    const tableId = await idOf(writer, change.table);
    await writer.renameTable(change.table, change.to);
    await writer.update(system(TABLES), { id: tableId }, { name: change.to });
    return [tableId, ...(await dependents(writer, tableId))];
  },
};
