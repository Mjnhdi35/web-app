import { SchemaError } from '../../model/errors.ts';
import { columnIn, isIndexed } from '../draft.ts';
import { idOf } from '../stored-fields.ts';
import { addIndex as storeIndex } from '../stored-indexes.ts';
import { verdict, type Kind } from './kind.ts';

export const addIndex: Kind<'add_index'> = {
  async plan(draft, change) {
    const table = await draft.existing(change.table);
    const columns = change.columns.map((c) => columnIn(table, change.table, c.name));
    const [first] = columns;
    const plain = columns.length === 1 && change.columns[0]?.descending === false;
    if (plain && first !== undefined && (first.model.identity || isIndexed(table, first))) {
      throw new SchemaError(`${change.table}: the column is indexed already`);
    }
    table.indexes.set(draft.nextKey(), { columns, plain });
    return verdict('scan');
  },

  async apply({ writer, system }, change) {
    const tableId = await idOf(writer, change.table);
    const table = { id: tableId, name: change.table };
    await storeIndex(writer, system, table, change.columns, change.is_unique);
    return [tableId];
  },
};
