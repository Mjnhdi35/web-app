import { FIELDS } from '@web-app/metadata';
import { requireFreeName } from '../draft.ts';
import { below, refusal } from '../refusal.ts';
import { modelOf } from '../requests.ts';
import { refuseAutomatic, requireFillable } from '../rules.ts';
import { idOf, insertField } from '../stored-fields.ts';
import { verdict, type Kind } from './kind.ts';

export const addColumn: Kind<'add_column'> = {
  async plan(draft, change) {
    const table = await draft.existing(change.table);
    const holdsRecords = table.origin !== null && (await draft.reader.countRows(table.origin)) > 0;
    try {
      const model = modelOf(change.column);
      requireFreeName(table, change.table, model.name);
      requireFillable(change.table, model);
      refuseAutomatic(change.table, model);
      if (holdsRecords && !model.is_nullable && model.default === null) {
        const message = 'a required column needs a default while there are records';
        throw refusal(`${change.table}.${model.name}`, message, 'is_nullable');
      }
      table.columns.set(model.name, { origin: null, model });
    } catch (error) {
      throw below('column', error);
    }
    return verdict();
  },

  async apply({ writer, system }, change) {
    const tableId = await idOf(writer, change.table);
    const column = modelOf(change.column);
    const fields = await writer.find(FIELDS, { table_id: tableId });
    const last = Math.max(0, ...fields.map((record) => Number(record['position'])));
    await writer.addColumn(change.table, column);
    await insertField(writer, system, tableId, column, last + 1);
    return [tableId];
  },
};
