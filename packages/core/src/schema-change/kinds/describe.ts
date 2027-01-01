import { FIELDS, TABLES } from '../../metadata/system-tables.ts';
import type { Row } from '../../model/definition.ts';
import { SchemaError, ValidationError } from '../../model/errors.ts';
import { problems } from '../../model/record-problems.ts';
import { changeable, columnIn, type Draft } from '../draft.ts';
import { namesRecords } from '../requests.ts';
import { fieldIds, idOf } from '../stored-fields.ts';
import { verdict, type Kind } from './kind.ts';

/** The values of the columns a developer added to the table that holds the described record. */
async function checkOwnValues(draft: Draft, table: string, values: Row): Promise<void> {
  const holder = await draft.existing(table);
  const columns = [...holder.columns.values()]
    .map((column) => column.model)
    .filter((model) => !model.identity && model.is_system !== true);
  const own = { name: table, columns, constraints: [], indexes: [], relations: [] };
  const found = problems(own, values, (field) => `values.${field}`, { partial: true });
  if (found.length > 0) throw new ValidationError(found);
}

export const describe: Kind<'describe'> = {
  async plan(draft, change) {
    const table = await draft.existing(change.table);
    if (change.column !== undefined) changeable(table, change.table, change.column);
    if (change.values !== undefined) {
      await checkOwnValues(draft, change.column === undefined ? TABLES : FIELDS, change.values);
    }
    if (typeof change.displayColumn === 'string') {
      const { model } = columnIn(table, change.table, change.displayColumn);
      if (!namesRecords(model)) {
        throw new SchemaError(
          `${change.table}.${model.name}: records are named by a string or text field`,
        );
      }
    }
    return verdict();
  },

  async apply({ writer, system }, change) {
    const tableId = await idOf(writer, change.table);
    const { column, description, label, displayColumn } = change;
    // Checked by the plan to name only columns a developer added.
    const values = {
      ...change.values,
      ...(description === undefined ? {} : { description }),
      ...(label === undefined ? {} : { label }),
    };
    if (column !== undefined) {
      await writer.update(system(FIELDS), { table_id: tableId, name: column }, values);
      return [tableId];
    }
    const display =
      typeof displayColumn === 'string'
        ? (await fieldIds(writer, tableId))(displayColumn)
        : displayColumn;
    await writer.update(
      system(TABLES),
      { id: tableId },
      { ...values, ...(display === undefined ? {} : { display_field_id: display }) },
    );
    return [tableId];
  },
};
