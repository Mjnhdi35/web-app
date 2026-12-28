/** Runs the steps of a checked plan: the real tables first, then the records about them. */
import type { SchemaReader, SchemaWriter } from '../database/adapter.ts';
import { altered, modelOf, type Change } from './requests.ts';
import { SchemaError } from '../errors.ts';
import { renameColumns, toStored } from '../records/filter.ts';
import type { Plan } from './planner.ts';
import {
  COLUMNS,
  CONSTRAINT_COLUMNS,
  CONSTRAINTS,
  INDEX_COLUMNS,
  INDEXES,
  PERMISSIONS,
  RELATIONS,
  SCHEMA_CHANGE_STEPS,
  SCHEMA_CHANGES,
  SCHEMA_STATE,
  TABLES,
  type ColumnModel,
  type TableDefinition,
} from '../schema/types.ts';

export type SystemTables = (name: string) => TableDefinition;

/** The definitions of the system tables the changes write to. */
export async function systemTables(reader: SchemaReader): Promise<SystemTables> {
  const loaded = new Map<string, TableDefinition>();
  for (const name of [
    TABLES,
    COLUMNS,
    CONSTRAINTS,
    CONSTRAINT_COLUMNS,
    INDEXES,
    INDEX_COLUMNS,
    RELATIONS,
    SCHEMA_STATE,
    SCHEMA_CHANGES,
    SCHEMA_CHANGE_STEPS,
    PERMISSIONS,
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

function columnRecord(column: ColumnModel) {
  return {
    name: column.name,
    type: column.type,
    length: column.length,
    precision: column.precision,
    scale: column.scale,
    nullable: column.nullable,
    default_value: column.default,
    generation: column.identity ? 'identity' : null,
    description: column.description ?? null,
  };
}

async function idOf(writer: SchemaWriter, table: string): Promise<number> {
  const [record] = await writer.find(TABLES, { name: table });
  const id = record?.['id'];
  if (typeof id !== 'number') throw new SchemaError(`${table}: no table with that name`);
  return id;
}

async function columnIds(writer: SchemaWriter, tableId: number): Promise<(name: string) => number> {
  const columns = await writer.find(COLUMNS, { table_id: tableId });
  return (name) => {
    const id = columns.find((c) => c['name'] === name)?.['id'];
    if (typeof id !== 'number') throw new SchemaError(`${name}: no such column`);
    return id;
  };
}

/** Constraint and index names come from their ids, so no rename can make two collide. */
async function insertNamed(
  writer: SchemaWriter,
  table: TableDefinition,
  prefix: string,
  record: Record<string, unknown>,
): Promise<{ id: number; name: string }> {
  const id = await writer.insert(table, { ...record, name: 'sys_new' });
  const name = `sys_${prefix}${String(id)}`;
  await writer.update(table, { id }, { name });
  return { id, name };
}

async function addIndex(
  writer: SchemaWriter,
  system: SystemTables,
  table: { id: number; name: string },
  columns: readonly { name: string; descending: boolean }[],
  unique: boolean,
): Promise<void> {
  const index = await insertNamed(writer, system(INDEXES), 'i', {
    table_id: table.id,
    is_unique: unique,
  });
  const idFor = await columnIds(writer, table.id);
  for (const [position, column] of columns.entries()) {
    await writer.insert(system(INDEX_COLUMNS), {
      index_id: index.id,
      column_id: idFor(column.name),
      position: position + 1,
      descending: column.descending,
    });
  }
  await writer.createIndex(table.name, { name: index.name, unique, columns });
}

/** The tables whose relations rest on these constraints. */
async function relatedTo(writer: SchemaWriter, constraintIds: number[]): Promise<number[]> {
  const tables: number[] = [];
  for (const id of constraintIds) {
    for (const column of ['constraint_id', 'through_constraint_id']) {
      const relations = await writer.find(RELATIONS, { [column]: id });
      tables.push(...relations.map((r) => Number(r['table_id'])));
    }
  }
  return tables;
}

/** The tables whose definitions name this one or its columns. */
async function dependents(writer: SchemaWriter, tableId: number): Promise<number[]> {
  const constraints = [
    ...(await writer.find(CONSTRAINTS, { table_id: tableId })),
    ...(await writer.find(CONSTRAINTS, { referenced_table_id: tableId })),
  ];
  const related = await relatedTo(
    writer,
    constraints.map((c) => Number(c['id'])),
  );
  return [...constraints.map((c) => Number(c['table_id'])), ...related];
}

/** The foreign key of a junction table that starts at this column. */
async function foreignKeyOn(writer: SchemaWriter, tableId: number, column: string) {
  const columnId = (await columnIds(writer, tableId))(column);
  const links = await writer.find(CONSTRAINT_COLUMNS, { column_id: columnId });
  for (const link of links) {
    const [constraint] = await writer.find(CONSTRAINTS, { id: Number(link['constraint_id']) });
    if (constraint?.['kind'] === 'foreign_key') {
      return { id: Number(constraint['id']), target: Number(constraint['referenced_table_id']) };
    }
  }
  throw new SchemaError(`${column}: the column has no relation`);
}

async function createTable(
  writer: SchemaWriter,
  system: SystemTables,
  change: Extract<Change, { kind: 'create_table' }>,
): Promise<number> {
  const id = {
    ...modelOf({ name: 'id', type: 'integer', nullable: false }),
    identity: true,
  };
  const columns = [id, ...change.columns.map(modelOf)];
  const tableId = await writer.insert(system(TABLES), {
    name: change.table,
    description: change.description ?? null,
  });
  // Named by id, so a rename keeps it and a new table of the old name does not collide.
  const primaryKey = `sys_t${String(tableId)}_pkey`;
  await writer.createTable(change.table, columns, primaryKey);
  const ids: number[] = [];
  for (const [index, column] of columns.entries()) {
    const record = { ...columnRecord(column), table_id: tableId, position: index + 1 };
    ids.push(await writer.insert(system(COLUMNS), record));
  }
  const constraintId = await writer.insert(system(CONSTRAINTS), {
    table_id: tableId,
    name: primaryKey,
    kind: 'primary_key',
  });
  await writer.insert(system(CONSTRAINT_COLUMNS), {
    constraint_id: constraintId,
    column_id: ids[0],
    position: 1,
  });
  return tableId;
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
      const constraints = await writer.find(CONSTRAINTS, { table_id: tableId });
      const related = await relatedTo(
        writer,
        constraints.map((c) => Number(c['id'])),
      );
      await writer.dropTable(change.table);
      // Constraints and indexes go first: they hold on to column records.
      await writer.remove(CONSTRAINTS, { table_id: tableId });
      await writer.remove(INDEXES, { table_id: tableId });
      await writer.remove(TABLES, { id: tableId });
      return related;
    }
    case 'add_column': {
      const column = modelOf(change.column);
      const columns = await writer.find(COLUMNS, { table_id: tableId });
      const last = Math.max(0, ...columns.map((record) => Number(record['position'])));
      await writer.addColumn(change.table, column);
      await writer.insert(system(COLUMNS), {
        ...columnRecord(column),
        table_id: tableId,
        position: last + 1,
      });
      break;
    }
    case 'describe': {
      const values = { description: change.description };
      if (change.column === undefined) {
        await writer.update(system(TABLES), { id: tableId }, values);
      } else {
        const where = { table_id: tableId, name: change.column };
        await writer.update(system(COLUMNS), where, values);
      }
      break;
    }
    case 'rename_column':
      await writer.renameColumn(change.table, change.column, change.to);
      await writer.update(
        system(COLUMNS),
        { table_id: tableId, name: change.column },
        { name: change.to },
      );
      return [tableId, ...(await dependents(writer, tableId))];
    case 'delete_column': {
      const columnId = (await columnIds(writer, tableId))(change.column);
      for (const permission of await writer.find(PERMISSIONS, { table_id: tableId })) {
        const fields: unknown = permission['fields'];
        if (!Array.isArray(fields) || !fields.includes(columnId)) continue;
        // A list that ends up empty allows no field; only a missing list allows all.
        const left = fields.filter((id) => id !== columnId);
        const where = { id: Number(permission['id']) };
        await writer.update(system(PERMISSIONS), where, { fields: left });
      }
      await writer.dropColumn(change.table, change.column);
      await writer.remove(COLUMNS, { table_id: tableId, name: change.column });
      break;
    }
    case 'alter_column': {
      const definition = await writer.loadTable(change.table);
      const from = definition?.columns.find((c) => c.name === change.column);
      if (from === undefined) throw new SchemaError(`${change.column}: no such column`);
      const to = altered(from, change);
      await writer.alterColumn(change.table, from, to);
      await writer.update(
        system(COLUMNS),
        { table_id: tableId, name: change.column },
        columnRecord(to),
      );
      break;
    }
    case 'add_constraint': {
      const idFor = await columnIds(writer, tableId);
      const { constraint } = change;
      const stored =
        constraint.kind === 'check' ? toStored(constraint.condition, idFor) : undefined;
      const { id, name } = await insertNamed(writer, system(CONSTRAINTS), 'c', {
        table_id: tableId,
        kind: constraint.kind,
        condition: stored ?? null,
      });
      if (constraint.kind === 'check') {
        const condition = renameColumns(constraint.condition, (n) => n);
        await writer.addConstraint(change.table, { kind: 'check', name, condition });
        break;
      }
      for (const [position, column] of constraint.columns.entries()) {
        await writer.insert(system(CONSTRAINT_COLUMNS), {
          constraint_id: id,
          column_id: idFor(column),
          position: position + 1,
        });
      }
      await writer.addConstraint(change.table, {
        kind: 'unique',
        name,
        columns: constraint.columns,
      });
      break;
    }
    case 'drop_constraint': {
      const [constraint] = await writer.find(CONSTRAINTS, {
        table_id: tableId,
        name: change.constraint,
      });
      const id = Number(constraint?.['id']);
      const related = await relatedTo(writer, [id]);
      await writer.dropConstraint(change.table, change.constraint);
      await writer.remove(CONSTRAINTS, { id });
      return [tableId, ...related];
    }
    case 'add_index':
      await addIndex(writer, system, table, change.columns, change.unique);
      break;
    case 'drop_index':
      await writer.dropIndex(change.index);
      await writer.remove(INDEXES, { table_id: tableId, name: change.index });
      break;
    case 'add_relation': {
      const targetId = await idOf(writer, change.target);
      const columnId = (await columnIds(writer, tableId))(change.column);
      const targetColumnId = (await columnIds(writer, targetId))('id');
      const { id, name } = await insertNamed(writer, system(CONSTRAINTS), 'c', {
        table_id: tableId,
        kind: 'foreign_key',
        referenced_table_id: targetId,
        on_delete: change.onDelete,
      });
      await writer.insert(system(CONSTRAINT_COLUMNS), {
        constraint_id: id,
        column_id: columnId,
        referenced_column_id: targetColumnId,
        position: 1,
      });
      await writer.addConstraint(change.table, {
        kind: 'foreign_key',
        name,
        columns: [change.column],
        references: { table: change.target, columns: ['id'] },
        onDelete: change.onDelete,
      });
      // Reading the relation from the other side, and deleting there, searches this column.
      await addIndex(writer, system, table, [{ name: change.column, descending: false }], false);
      await writer.insert(system(RELATIONS), {
        table_id: tableId,
        name: change.name,
        constraint_id: id,
        direction: 'forward',
      });
      if (change.reverseName === undefined) break;
      await writer.insert(system(RELATIONS), {
        table_id: targetId,
        name: change.reverseName,
        constraint_id: id,
        direction: 'reverse',
      });
      return [tableId, targetId];
    }
    case 'add_many_to_many': {
      const throughId = await idOf(writer, change.through);
      const first = await foreignKeyOn(writer, throughId, change.column);
      const second = await foreignKeyOn(writer, throughId, change.targetColumn);
      await writer.insert(system(RELATIONS), {
        table_id: tableId,
        name: change.name,
        constraint_id: first.id,
        direction: 'reverse',
        through_constraint_id: second.id,
      });
      if (change.reverseName === undefined) break;
      await writer.insert(system(RELATIONS), {
        table_id: second.target,
        name: change.reverseName,
        constraint_id: second.id,
        direction: 'reverse',
        through_constraint_id: first.id,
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
  schemaVersion: number,
): Promise<void> {
  const state = system(SCHEMA_STATE);
  for (const tableId of tableIds) {
    // A table deleted later in the same change has no row and needs none.
    if ((await writer.find(TABLES, { id: tableId })).length === 0) continue;
    const [record] = await writer.find(SCHEMA_STATE, { table_id: tableId });
    if (record === undefined) await writer.insert(state, { table_id: tableId, version: 1 });
    else {
      const version = Number(record['version']) + 1;
      await writer.update(state, { table_id: tableId }, { version });
    }
  }
  await writer.update(state, { id: 1 }, { version: schemaVersion });
}

export interface Outcome {
  readonly plan: Plan;
  readonly actorId: number | null;
  readonly startedAt: string;
  /** The step that failed and why; undefined when all were applied. */
  readonly failure?: { readonly step: number; readonly message: string };
}

export async function record(
  writer: SchemaWriter,
  system: SystemTables,
  { plan, actorId, startedAt, failure }: Outcome,
): Promise<void> {
  const changeId = await writer.insert(system(SCHEMA_CHANGES), {
    base_version: plan.baseVersion,
    status: failure === undefined ? 'applied' : 'failed',
    plan: plan.steps,
    destructive: plan.destructive,
    actor_id: actorId,
    created_at: startedAt,
    finished_at: new Date().toISOString(),
  });
  for (const [index, { change }] of plan.steps.entries()) {
    // After a failure the whole transaction is undone, so no step stays applied.
    const failed = failure?.step === index;
    const unapplied = failed ? 'failed' : 'planned';
    await writer.insert(system(SCHEMA_CHANGE_STEPS), {
      change_id: changeId,
      position: index + 1,
      operation: change,
      status: failure === undefined ? 'applied' : unapplied,
      error: failed ? failure.message : null,
    });
  }
}
