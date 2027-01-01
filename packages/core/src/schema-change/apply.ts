/** Runs the steps of a checked plan: the real tables first, then the records about them. */
import {
  fieldOptions,
  type SysField,
  type SysIndex,
  type SysIndexField,
  type SysRelation,
  type SysSchemaChange,
  type SysSchemaChangeStep,
  type SysTable,
} from '@web-app/validation';
import type { SchemaReader, SchemaWriter } from '../database/adapter.ts';
import { changedNow, createdNow } from '../metadata/system-records.ts';
import {
  CHANGE_STEPS,
  CHANGES,
  CHECKS,
  FIELDS,
  ID_FIELD,
  INDEX_FIELDS,
  INDEXES,
  LINKS,
  names,
  RELATIONS,
  TABLES,
} from '../metadata/system-tables.ts';
import { type ColumnModel, idColumn, type Row, type TableDefinition } from '../model/definition.ts';
import { SchemaError } from '../model/errors.ts';
import { renameColumns, toStored } from '../model/filter.ts';
import type { Plan } from './planner.ts';
import { altered, type Change, modelOf, namesRecords } from './requests.ts';

export type SystemTables = (name: string) => TableDefinition;

/** The definitions of the system tables the changes write to. */
export async function systemTables(reader: SchemaReader): Promise<SystemTables> {
  const loaded = new Map<string, TableDefinition>();
  for (const name of [
    TABLES,
    FIELDS,
    RELATIONS,
    LINKS,
    INDEXES,
    INDEX_FIELDS,
    CHECKS,
    CHANGES,
    CHANGE_STEPS,
  ]) {
    const definition = await reader.loadTable(name);
    if (definition !== undefined) loaded.set(name, definition);
  }
  return (name) => {
    const definition = loaded.get(name);
    if (definition === undefined) throw new SchemaError(`${name} is missing; migrate first`);
    return definition;
  };
}

/** The settings that are set, for the one column that holds them. */
function optionsOf(column: ColumnModel) {
  const { length, precision, scale } = column;
  const { min = null, max = null, format = null, choices = null } = column;
  const { label = null, widget = null, auto = null } = column;
  const sizes = { length, precision, scale, default: column.default };
  const settings = { ...sizes, min, max, format, choices, label, widget, auto };
  return Object.fromEntries(Object.entries(settings).filter(([, value]) => value !== null));
}

function fieldRecord(column: ColumnModel) {
  return {
    name: column.name,
    type: column.type,
    is_nullable: column.is_nullable,
    options: fieldOptions.parse(optionsOf(column)),
    description: column.description ?? null,
  } satisfies Partial<SysField>;
}

async function insertField(
  writer: SchemaWriter,
  system: SystemTables,
  tableId: number,
  column: ColumnModel,
  position: number,
): Promise<void> {
  await writer.insert(system(FIELDS), {
    ...fieldRecord(column),
    table_id: tableId,
    position,
    is_unique: false,
    is_indexed: false,
    is_system: false,
    is_hidden: false,
  } satisfies Omit<SysField, 'id'>);
}

async function idOf(writer: SchemaWriter, table: string): Promise<number> {
  const [record] = await writer.find(TABLES, { name: table });
  const id = record?.['id'];
  if (typeof id !== 'number') throw new SchemaError(`${table}: no table with that name`);
  return id;
}

async function fieldIds(writer: SchemaWriter, tableId: number): Promise<(name: string) => number> {
  const fields = await writer.find(FIELDS, { table_id: tableId });
  return (name) => {
    if (name === 'id') return ID_FIELD;
    const id = fields.find((f) => f['name'] === name)?.['id'];
    if (typeof id !== 'number') throw new SchemaError(`${name}: no such column`);
    return id;
  };
}

/** A flag on the field when it can say it all, records of an index when it cannot. */
async function addIndex(
  writer: SchemaWriter,
  system: SystemTables,
  table: { id: number; name: string },
  columns: readonly { name: string; descending: boolean }[],
  unique: boolean,
): Promise<void> {
  const idFor = await fieldIds(writer, table.id);
  const [first] = columns;
  if (first !== undefined && columns.length === 1 && !first.descending) {
    const id = idFor(first.name);
    await writer.update(system(FIELDS), { id }, { [unique ? 'is_unique' : 'is_indexed']: true });
    if (unique) {
      const name = names.uniqueField(id);
      await writer.addConstraint(table.name, { kind: 'unique', name, columns: [first.name] });
    } else {
      const name = names.indexedField(id);
      await writer.createIndex(table.name, { name, is_unique: unique, columns });
    }
    return;
  }
  const indexId = await writer.insert(system(INDEXES), {
    table_id: table.id,
    is_unique: unique,
  } satisfies Omit<SysIndex, 'id'>);
  for (const [position, column] of columns.entries()) {
    const fieldId = idFor(column.name);
    await writer.insert(system(INDEX_FIELDS), {
      index_id: indexId,
      field_id: fieldId === ID_FIELD ? null : fieldId,
      position: position + 1,
      descending: column.descending,
    } satisfies Omit<SysIndexField, 'id'>);
  }
  const name = names.index(indexId);
  if (unique) {
    const own = columns.map((c) => c.name);
    await writer.addConstraint(table.name, { kind: 'unique', name, columns: own });
  } else await writer.createIndex(table.name, { name, is_unique: unique, columns });
}

/** The id inside a name such as `sys_f12_key`. */
const idIn = (name: string) => Number(/\d+/.exec(name)?.[0]);

/** The tables whose definitions read these relations. */
async function relatedTo(writer: SchemaWriter, relations: readonly Row[]): Promise<number[]> {
  const tables: number[] = [];
  const sourceOf = async (relation: Row) => {
    const [field] = await writer.find(FIELDS, { id: Number(relation['field_id']) });
    return Number(field?.['table_id']);
  };
  for (const relation of relations) {
    tables.push(await sourceOf(relation), Number(relation['target_table_id']));
    const id = Number(relation['id']);
    for (const link of await writer.find(LINKS, { target_relation_id: id })) {
      const near = await writer.find(RELATIONS, { id: Number(link['source_relation_id']) });
      tables.push(...near.map((r) => Number(r['target_table_id'])));
    }
  }
  return tables;
}

async function relationsOf(writer: SchemaWriter, tableId: number): Promise<Row[]> {
  const own: Row[] = [];
  for (const field of await writer.find(FIELDS, { table_id: tableId })) {
    own.push(...(await writer.find(RELATIONS, { field_id: Number(field['id']) })));
  }
  return own;
}

/** The tables whose definitions name this one or its columns. */
async function dependents(writer: SchemaWriter, tableId: number): Promise<number[]> {
  return relatedTo(writer, [
    ...(await relationsOf(writer, tableId)),
    ...(await writer.find(RELATIONS, { target_table_id: tableId })),
  ]);
}

/** The relation of a junction table that starts at this column. */
async function relationOn(writer: SchemaWriter, tableId: number, column: string) {
  const fieldId = (await fieldIds(writer, tableId))(column);
  const [relation] = await writer.find(RELATIONS, { field_id: fieldId });
  if (relation === undefined) throw new SchemaError(`${column}: the column has no relation`);
  return { id: Number(relation['id']), target: Number(relation['target_table_id']) };
}

async function createTable(
  writer: SchemaWriter,
  system: SystemTables,
  change: Extract<Change, { kind: 'create_table' }>,
): Promise<number> {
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
  return tableId;
}

async function dropConstraint(
  writer: SchemaWriter,
  system: SystemTables,
  table: { id: number; name: string },
  name: string,
): Promise<number[]> {
  const id = idIn(name);
  let related: number[] = [];
  if (name === names.foreignKey(id)) {
    related = await relatedTo(writer, await writer.find(RELATIONS, { id }));
    await writer.remove(RELATIONS, { id });
  } else if (name === names.check(id)) await writer.remove(CHECKS, { id });
  else if (name === names.uniqueField(id)) {
    await writer.update(system(FIELDS), { id }, { is_unique: false });
  } else await writer.remove(INDEXES, { id });
  await writer.dropConstraint(table.name, name);
  return [table.id, ...related];
}

/** There is no foreign key to do this (see the migration that added the column). */
async function clearDisplayField(
  writer: SchemaWriter,
  system: SystemTables,
  tableId: number,
  column: string,
): Promise<void> {
  const id = (await fieldIds(writer, tableId))(column);
  await writer.update(
    system(TABLES),
    { id: tableId, display_field_id: id },
    {
      display_field_id: null,
    },
  );
}

/** Returns the ids of the tables whose definition changed. */
export async function runStep(
  writer: SchemaWriter,
  system: SystemTables,
  change: Change,
): Promise<number[]> {
  if (change.kind === 'create_table') return [await createTable(writer, system, change)];

  const tableId = await idOf(writer, change.table);
  const table = { id: tableId, name: change.table };
  switch (change.kind) {
    case 'rename_table': {
      await writer.renameTable(change.table, change.to);
      await writer.update(system(TABLES), { id: tableId }, { name: change.to });
      return [tableId, ...(await dependents(writer, tableId))];
    }
    case 'delete_table': {
      const related = await relatedTo(writer, await relationsOf(writer, tableId));
      await writer.dropTable(change.table);
      // Indexes go first: they hold on to field records.
      await writer.remove(INDEXES, { table_id: tableId });
      await writer.remove(TABLES, { id: tableId });
      return related;
    }
    case 'add_column': {
      const column = modelOf(change.column);
      const fields = await writer.find(FIELDS, { table_id: tableId });
      const last = Math.max(0, ...fields.map((record) => Number(record['position'])));
      await writer.addColumn(change.table, column);
      await insertField(writer, system, tableId, column, last + 1);
      break;
    }
    case 'describe': {
      const { column, description, label, displayColumn } = change;
      // Checked by the planner to name only columns a developer added.
      const values = {
        ...change.values,
        ...(description === undefined ? {} : { description }),
        ...(label === undefined ? {} : { label }),
      };
      if (column !== undefined) {
        await writer.update(system(FIELDS), { table_id: tableId, name: column }, values);
        break;
      }
      const display =
        typeof displayColumn === 'string'
          ? (await fieldIds(writer, tableId))(displayColumn)
          : displayColumn;
      await writer.update(
        system(TABLES),
        { id: tableId },
        {
          ...values,
          ...(display === undefined ? {} : { display_field_id: display }),
        },
      );
      break;
    }
    case 'rename_column':
      await writer.renameColumn(change.table, change.column, change.to);
      await writer.update(
        system(FIELDS),
        { table_id: tableId, name: change.column },
        { name: change.to },
      );
      return [tableId, ...(await dependents(writer, tableId))];
    case 'delete_column':
      await clearDisplayField(writer, system, tableId, change.column);
      await writer.dropColumn(change.table, change.column);
      // Its place in permissions go with the record.
      await writer.remove(FIELDS, { table_id: tableId, name: change.column });
      break;
    case 'alter_column': {
      const definition = await writer.loadTable(change.table);
      const from = definition?.columns.find((c) => c.name === change.column);
      if (from === undefined) throw new SchemaError(`${change.column}: no such column`);
      const to = altered(from, change);
      await writer.alterColumn(change.table, from, to);
      const id = (await fieldIds(writer, tableId))(change.column);
      await writer.update(system(FIELDS), { id }, fieldRecord(to));
      if (!namesRecords(to)) {
        await clearDisplayField(writer, system, tableId, change.column);
      }
      break;
    }
    case 'add_constraint': {
      const { constraint } = change;
      if (constraint.kind === 'unique') {
        const columns = constraint.columns.map((name) => ({ name, descending: false }));
        await addIndex(writer, system, table, columns, true);
        break;
      }
      const condition = toStored(constraint.condition, await fieldIds(writer, tableId));
      const id = await writer.insert(system(CHECKS), { table_id: tableId, condition });
      await writer.addConstraint(change.table, {
        kind: 'check',
        name: names.check(id),
        condition: renameColumns(constraint.condition, (n) => n),
      });
      break;
    }
    case 'drop_constraint':
      return dropConstraint(writer, system, table, change.constraint);
    case 'add_index':
      await addIndex(writer, system, table, change.columns, change.is_unique);
      break;
    case 'drop_index': {
      const id = idIn(change.index);
      await writer.dropIndex(change.index);
      if (change.index === names.indexedField(id)) {
        await writer.update(system(FIELDS), { id }, { is_indexed: false });
      } else await writer.remove(INDEXES, { id });
      break;
    }
    case 'add_relation': {
      const targetId = await idOf(writer, change.target);
      const fieldId = (await fieldIds(writer, tableId))(change.column);
      const relationId = await writer.insert(system(RELATIONS), {
        field_id: fieldId,
        target_table_id: targetId,
        name: change.name,
        reverse_name: change.reverseName ?? null,
        on_delete: change.onDelete,
      } satisfies Omit<SysRelation, 'id'>);
      await writer.addConstraint(change.table, {
        kind: 'foreign_key',
        name: names.foreignKey(relationId),
        columns: [change.column],
        references: { table: change.target, columns: ['id'] },
        onDelete: change.onDelete,
      });
      // Reading the relation from the other side, and deleting there, searches this column.
      const [field] = await writer.find(FIELDS, { id: fieldId });
      if (field?.['is_indexed'] !== true) {
        const columns = [{ name: change.column, descending: false }];
        await addIndex(writer, system, table, columns, false);
      }
      return change.reverseName === undefined ? [tableId] : [tableId, targetId];
    }
    case 'add_many_to_many': {
      const throughId = await idOf(writer, change.through);
      const first = await relationOn(writer, throughId, change.column);
      const second = await relationOn(writer, throughId, change.targetColumn);
      await writer.insert(system(LINKS), {
        source_relation_id: first.id,
        target_relation_id: second.id,
        name: change.name,
      });
      if (change.reverseName === undefined) break;
      await writer.insert(system(LINKS), {
        source_relation_id: second.id,
        target_relation_id: first.id,
        name: change.reverseName,
      });
      return [tableId, second.target];
    }
  }
  return [tableId];
}

export async function raiseVersions(
  writer: SchemaWriter,
  system: SystemTables,
  tableIds: ReadonlySet<number>,
): Promise<void> {
  for (const id of tableIds) {
    // A table deleted later in the same change has no row and needs none.
    const [record] = await writer.find(TABLES, { id });
    if (record === undefined) continue;
    await writer.update(
      system(TABLES),
      { id },
      {
        version: Number(record['version']) + 1,
        ...changedNow(),
      },
    );
  }
}

export interface Outcome {
  readonly plan: Plan;
  readonly actorId: number | null;
  readonly startedAt: string;
  /** The step that failed and why; undefined when all were applied. */
  readonly failure?: { readonly step: number; readonly message: string };
}

/** Records the change and its steps, and returns its id: the version of the schema. */
export async function record(
  writer: SchemaWriter,
  system: SystemTables,
  { plan, actorId, startedAt, failure }: Outcome,
): Promise<number> {
  const changeId = await writer.insert(system(CHANGES), {
    base_change_id: plan.baseVersion === 0 ? null : plan.baseVersion,
    request: plan.steps.map((step) => step.change),
    status: failure === undefined ? 'applied' : 'failed',
    error: failure?.message ?? null,
    actor_id: actorId,
    created_at: startedAt,
    finished_at: new Date().toISOString(),
  } satisfies Omit<SysSchemaChange, 'id'>);
  for (const [index, { change, cost, destructive }] of plan.steps.entries()) {
    // After a failure the whole transaction is undone, so no step stays applied.
    const failed = failure?.step === index;
    const unapplied = failed ? 'failed' : 'planned';
    await writer.insert(system(CHANGE_STEPS), {
      change_id: changeId,
      position: index + 1,
      operation: change,
      cost,
      loses_data: destructive,
      status: failure === undefined ? 'applied' : unapplied,
      error: failed ? failure.message : null,
    } satisfies Omit<SysSchemaChangeStep, 'id'>);
  }
  return changeId;
}
