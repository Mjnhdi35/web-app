import { FIELDS, INDEXES, names } from '../../metadata/system-tables.ts';
import { SchemaError } from '../../model/errors.ts';
import { idOf } from '../stored-fields.ts';
import { idIn } from '../stored-indexes.ts';
import { verdict, type Kind } from './kind.ts';

export const dropIndex: Kind<'drop_index'> = {
  async plan(draft, change) {
    const table = await draft.existing(change.table);
    if (!table.indexes.delete(change.index)) {
      throw new SchemaError(`${change.table}: no index ${change.index}`);
    }
    return verdict();
  },

  async apply({ writer, system }, change) {
    const tableId = await idOf(writer, change.table);
    const id = idIn(change.index);
    await writer.dropIndex(change.index);
    if (change.index === names.indexedField(id)) {
      await writer.update(system(FIELDS), { id }, { is_indexed: false });
    } else await writer.remove(INDEXES, { id });
    return [tableId];
  },
};
