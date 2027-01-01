import type { SysTable } from '@web-app/validation';
import { createdNow } from '../../metadata/system-records.ts';
import { names, TABLES } from '../../metadata/system-tables.ts';
import { idColumn } from '../../model/definition.ts';
import { requireFreeName, type DraftColumn, type DraftTable } from '../draft.ts';
import { modelOf } from '../requests.ts';
import { insertField } from '../stored-fields.ts';
import { verdict, type Kind } from './kind.ts';

export const createTable: Kind<'create_table'> = {
  async plan(draft, change) {
    await draft.requireFree(change.table);
    const id: DraftColumn = { origin: null, model: idColumn(change.idType) };
    const table: DraftTable = {
      origin: null,
      columns: new Map([['id', id]]),
      constraints: new Map([[draft.nextKey(), { kind: 'primary_key', columns: [id] }]]),
      indexes: new Map(),
      relations: new Set(),
    };
    for (const spec of change.columns) {
      requireFreeName(table, change.table, spec.name);
      table.columns.set(spec.name, { origin: null, model: modelOf(spec) });
    }
    draft.tables.set(change.table, table);
    return verdict();
  },

  async apply({ writer, system }, change) {
    const columns = change.columns.map(modelOf);
    const tableId = await writer.insert(system(TABLES), {
      name: change.table,
      description: change.description ?? null,
      version: 0,
      is_system: false,
      id_type: change.idType,
      ...createdNow(),
    } satisfies Omit<SysTable, 'id'>);
    await writer.createTable(
      change.table,
      [idColumn(change.idType), ...columns],
      names.primaryKey(tableId),
    );
    for (const [index, column] of columns.entries()) {
      await insertField(writer, system, tableId, column, index + 1);
    }
    return [tableId];
  },
};
