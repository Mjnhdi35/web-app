import * as z from 'zod';
import type { Adapter, SchemaReader, SchemaWriter } from './adapter.ts';
import { AdapterError, SchemaError } from './errors.ts';
import {
  COLUMNS,
  columnTypes,
  CONSTRAINT_COLUMNS,
  CONSTRAINTS,
  INDEXES,
  SCHEMA_CHANGE_STEPS,
  SCHEMA_CHANGES,
  SCHEMA_STATE,
  TABLES,
  valueSchema,
  type ColumnModel,
  type TableDefinition,
} from './schema.ts';

const name = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,62}$/, { error: 'invalid name: use a-z, 0-9 and _' });

const columnSpec = z.strictObject({
  name,
  type: z.enum(columnTypes),
  length: z.int().min(1).max(10_485_760).optional(),
  precision: z.int().min(1).max(1000).optional(),
  scale: z.int().min(0).max(1000).optional(),
  nullable: z.boolean(),
  default: z.json().optional(),
});

const schemaChange = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('create_table'),
    table: name,
    description: z.string().optional(),
    columns: z.array(columnSpec),
  }),
  z.strictObject({ kind: z.literal('rename_table'), table: name, to: name }),
  z.strictObject({ kind: z.literal('delete_table'), table: name }),
  z.strictObject({ kind: z.literal('add_column'), table: name, column: columnSpec }),
  z.strictObject({ kind: z.literal('rename_column'), table: name, column: name, to: name }),
  z.strictObject({ kind: z.literal('delete_column'), table: name, column: name }),
]);

export type SchemaChange = z.input<typeof schemaChange>;
type Change = z.output<typeof schemaChange>;
type ColumnSpec = z.output<typeof columnSpec>;

export interface Plan {
  /** The schema version the plan was made from. */
  readonly baseVersion: number;
  readonly steps: readonly {
    readonly change: Change;
    readonly destructive: boolean;
    /** Records, or values in the column, that the step throws away. */
    readonly lost: number;
  }[];
  readonly destructive: boolean;
}

export interface SchemaChanges {
  plan(changes: readonly SchemaChange[]): Promise<Plan>;
  apply(
    plan: Plan,
    options?: { readonly confirmDataLoss?: boolean; readonly actorId?: number },
  ): Promise<{ readonly version: number }>;
}

/** A table as it will be at this point of a plan, and where its records are now. */
interface Planned {
  readonly origin: string | null;
  readonly columns: Map<string, { readonly origin: string | null; readonly locked: boolean }>;
}

const idColumn: ColumnModel = {
  name: 'id',
  type: 'integer',
  length: null,
  precision: null,
  scale: null,
  nullable: false,
  default: null,
  identity: true,
};

function modelOf(spec: ColumnSpec): ColumnModel {
  const column: ColumnModel = {
    name: spec.name,
    type: spec.type,
    length: spec.type === 'string' ? (spec.length ?? 255) : null,
    precision: spec.type === 'decimal' ? (spec.precision ?? null) : null,
    scale: spec.type === 'decimal' ? (spec.scale ?? null) : null,
    nullable: spec.nullable,
    default: spec.default ?? null,
    identity: false,
  };
  if (column.default !== null && !valueSchema(column).safeParse(column.default).success) {
    throw new SchemaError(`${column.name}: the default has the wrong type`);
  }
  return column;
}

function refuseSystem(table: string): void {
  if (table.startsWith('sys_')) throw new SchemaError(`${table}: system tables cannot be changed`);
}

function refuseReserved(table: string): void {
  if (table.startsWith('sys_')) throw new SchemaError(`${table}: names with sys_ are reserved`);
}

async function readVersion(reader: SchemaReader): Promise<number> {
  const [state] = await reader.find(SCHEMA_STATE, { id: 1 });
  const version = state?.['version'];
  if (typeof version !== 'number')
    throw new SchemaError('the schema has no version; migrate first');
  return version;
}

/** Checks each change against the tables as the earlier ones leave them. */
async function buildPlan(reader: SchemaReader, changes: readonly Change[]): Promise<Plan> {
  const planned = new Map<string, Planned | null>();

  const find = async (table: string): Promise<Planned | null> => {
    const known = planned.get(table);
    if (known !== undefined) return known;
    const definition = await reader.loadTable(table);
    const locked = new Set(
      definition?.constraints.flatMap((c) => (c.kind === 'check' ? [] : c.columns)),
    );
    for (const index of definition?.indexes ?? []) {
      for (const column of index.columns) locked.add(column.name);
    }
    const loaded =
      definition === undefined
        ? null
        : {
            origin: table,
            columns: new Map(
              definition.columns.map((c) => [
                c.name,
                { origin: c.name, locked: locked.has(c.name) },
              ]),
            ),
          };
    planned.set(table, loaded);
    return loaded;
  };
  const existing = async (table: string): Promise<Planned> => {
    const found = await find(table);
    if (found === null) throw new SchemaError(`${table}: no table with that name`);
    return found;
  };
  const free = async (table: string): Promise<void> => {
    refuseReserved(table);
    if ((await find(table)) !== null) throw new SchemaError(`${table}: the table already exists`);
  };
  const columnIn = (table: Planned, tableName: string, column: string) => {
    const found = table.columns.get(column);
    if (found === undefined) throw new SchemaError(`${tableName}.${column}: no such column`);
    if (column === 'id') throw new SchemaError(`${tableName}.id: the id column cannot be changed`);
    return found;
  };
  const freeColumn = (table: Planned, tableName: string, column: string) => {
    if (table.columns.has(column)) {
      throw new SchemaError(`${tableName}.${column}: the column already exists`);
    }
  };

  const steps: Plan['steps'][number][] = [];
  const step = (change: Change, destructive = false, lost = 0) =>
    steps.push({ change, destructive, lost });

  for (const change of changes) {
    if (change.kind !== 'create_table') refuseSystem(change.table);
    switch (change.kind) {
      case 'create_table': {
        await free(change.table);
        const columns = new Map([['id', { origin: null, locked: true }]]);
        const table = { origin: null, columns };
        for (const spec of change.columns) {
          freeColumn(table, change.table, spec.name);
          modelOf(spec);
          columns.set(spec.name, { origin: null, locked: false });
        }
        planned.set(change.table, table);
        step(change);
        break;
      }
      case 'rename_table': {
        const table = await existing(change.table);
        await free(change.to);
        planned.set(change.to, table);
        planned.set(change.table, null);
        step(change);
        break;
      }
      case 'delete_table': {
        const table = await existing(change.table);
        const lost = table.origin === null ? 0 : await reader.countRows(table.origin);
        planned.set(change.table, null);
        step(change, true, lost);
        break;
      }
      case 'add_column': {
        const table = await existing(change.table);
        const column = modelOf(change.column);
        freeColumn(table, change.table, column.name);
        const holdsRecords = table.origin !== null && (await reader.countRows(table.origin)) > 0;
        if (holdsRecords && !column.nullable && column.default === null) {
          throw new SchemaError(
            `${change.table}.${column.name}: a required column needs a default while there are records`,
          );
        }
        table.columns.set(column.name, { origin: null, locked: false });
        step(change);
        break;
      }
      case 'rename_column': {
        const table = await existing(change.table);
        const column = columnIn(table, change.table, change.column);
        freeColumn(table, change.table, change.to);
        table.columns.delete(change.column);
        table.columns.set(change.to, column);
        step(change);
        break;
      }
      case 'delete_column': {
        const table = await existing(change.table);
        const column = columnIn(table, change.table, change.column);
        if (column.locked) {
          throw new SchemaError(`${change.table}.${change.column}: a key or index uses the column`);
        }
        const lost =
          table.origin === null || column.origin === null
            ? 0
            : await reader.countRows(table.origin, column.origin);
        table.columns.delete(change.column);
        step(change, true, lost);
        break;
      }
    }
  }
  return {
    baseVersion: await readVersion(reader),
    steps,
    destructive: steps.some((s) => s.destructive),
  };
}

/** The definitions of the system tables the changes write to. */
async function systemTables(reader: SchemaReader): Promise<(name: string) => TableDefinition> {
  const names = [
    TABLES,
    COLUMNS,
    CONSTRAINTS,
    CONSTRAINT_COLUMNS,
    SCHEMA_STATE,
    SCHEMA_CHANGES,
    SCHEMA_CHANGE_STEPS,
  ];
  const loaded = new Map<string, TableDefinition>();
  for (const table of names) {
    const definition = await reader.loadTable(table);
    if (definition !== undefined) loaded.set(table, definition);
  }
  return (table) => {
    const definition = loaded.get(table);
    if (definition === undefined) throw new SchemaError(`${table} is missing; migrate first`);
    return definition;
  };
}

function columnRecord(column: ColumnModel, tableId: number, position: number) {
  return {
    table_id: tableId,
    name: column.name,
    position,
    type: column.type,
    length: column.length,
    precision: column.precision,
    scale: column.scale,
    nullable: column.nullable,
    default_value: column.default,
    generation: column.identity ? 'identity' : null,
  };
}

async function idOf(writer: SchemaWriter, table: string): Promise<number> {
  const [record] = await writer.find(TABLES, { name: table });
  const id = record?.['id'];
  if (typeof id !== 'number') throw new SchemaError(`${table}: no table with that name`);
  return id;
}

/** Changes the real table and its records. Returns the id of the table to re-version. */
async function runStep(
  writer: SchemaWriter,
  system: (name: string) => TableDefinition,
  change: Change,
): Promise<number | null> {
  if (change.kind === 'create_table') {
    const columns = [idColumn, ...change.columns.map(modelOf)];
    const tableId = await writer.insert(system(TABLES), {
      name: change.table,
      description: change.description ?? null,
    });
    // Named by id, so a rename keeps it and a new table of the old name does not collide.
    const primaryKey = `sys_t${String(tableId)}_pkey`;
    await writer.createTable(change.table, columns, primaryKey);
    const columnIds: number[] = [];
    for (const [index, column] of columns.entries()) {
      const record = columnRecord(column, tableId, index + 1);
      columnIds.push(await writer.insert(system(COLUMNS), record));
    }
    const constraintId = await writer.insert(system(CONSTRAINTS), {
      table_id: tableId,
      name: primaryKey,
      kind: 'primary_key',
    });
    await writer.insert(system(CONSTRAINT_COLUMNS), {
      constraint_id: constraintId,
      column_id: columnIds[0],
      position: 1,
    });
    return tableId;
  }

  const tableId = await idOf(writer, change.table);
  switch (change.kind) {
    case 'rename_table':
      await writer.renameTable(change.table, change.to);
      await writer.update(system(TABLES), { id: tableId }, { name: change.to });
      break;
    case 'delete_table':
      await writer.dropTable(change.table);
      // Constraints and indexes go first: they hold on to column records.
      await writer.remove(CONSTRAINTS, { table_id: tableId });
      await writer.remove(INDEXES, { table_id: tableId });
      await writer.remove(TABLES, { id: tableId });
      return null;
    case 'add_column': {
      const column = modelOf(change.column);
      const columns = await writer.find(COLUMNS, { table_id: tableId });
      const last = Math.max(0, ...columns.map((record) => Number(record['position'])));
      await writer.addColumn(change.table, column);
      await writer.insert(system(COLUMNS), columnRecord(column, tableId, last + 1));
      break;
    }
    case 'rename_column':
      await writer.renameColumn(change.table, change.column, change.to);
      await writer.update(
        system(COLUMNS),
        { table_id: tableId, name: change.column },
        { name: change.to },
      );
      break;
    case 'delete_column':
      await writer.dropColumn(change.table, change.column);
      await writer.remove(COLUMNS, { table_id: tableId, name: change.column });
      break;
  }
  return tableId;
}

async function raiseVersions(
  writer: SchemaWriter,
  system: (name: string) => TableDefinition,
  tableIds: ReadonlySet<number>,
  schemaVersion: number,
): Promise<void> {
  const state = system(SCHEMA_STATE);
  for (const tableId of tableIds) {
    const [record] = await writer.find(SCHEMA_STATE, { table_id: tableId });
    // A table deleted later in the same change has no row and needs none.
    if ((await writer.find(TABLES, { id: tableId })).length === 0) continue;
    if (record === undefined) await writer.insert(state, { table_id: tableId, version: 1 });
    else {
      const version = Number(record['version']) + 1;
      await writer.update(state, { table_id: tableId }, { version });
    }
  }
  await writer.update(state, { id: 1 }, { version: schemaVersion });
}

interface Outcome {
  readonly plan: Plan;
  readonly actorId: number | null;
  readonly startedAt: string;
  /** The step that failed and why; undefined when all were applied. */
  readonly failure?: { readonly step: number; readonly message: string };
}

async function record(
  writer: SchemaWriter,
  system: (name: string) => TableDefinition,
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

export function createSchemaChanges(adapter: Adapter): SchemaChanges {
  if (!adapter.capabilities.transactionalSchemaChanges) {
    throw new SchemaError('this database cannot change the schema in a transaction');
  }
  const parse = (changes: readonly unknown[]): Change[] => {
    const result = z.array(schemaChange).min(1).safeParse(changes);
    if (result.success) return result.data;
    throw new SchemaError(
      result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
    );
  };

  return {
    async plan(changes) {
      const parsed = parse(changes);
      return adapter.readSchema((reader) => buildPlan(reader, parsed));
    },

    async apply(plan, { confirmDataLoss = false, actorId } = {}) {
      const changes = parse(plan.steps.map((step) => step.change));
      const startedAt = new Date().toISOString();
      let running: number | undefined;
      let checked: Plan | undefined;
      try {
        return await adapter.changeSchema(async (writer) => {
          const version = await readVersion(writer);
          if (version !== plan.baseVersion) {
            throw new SchemaError('the schema changed since this plan was made; plan again');
          }
          // Built again under the lock: the plan given to us is not trusted.
          checked = await buildPlan(writer, changes);
          if (checked.destructive && !confirmDataLoss) {
            throw new SchemaError('this change loses data; confirm it to apply');
          }
          const system = await systemTables(writer);
          const touched = new Set<number>();
          for (const [index, change] of changes.entries()) {
            running = index;
            const tableId = await runStep(writer, system, change);
            if (tableId !== null) touched.add(tableId);
          }
          await raiseVersions(writer, system, touched, version + 1);
          await record(writer, system, {
            plan: checked,
            actorId: actorId ?? null,
            startedAt,
          });
          return { version: version + 1 };
        });
      } catch (error) {
        if (error instanceof AdapterError && running !== undefined && checked !== undefined) {
          const failed: Outcome = {
            plan: checked,
            actorId: actorId ?? null,
            startedAt,
            failure: { step: running, message: error.message },
          };
          try {
            await adapter.changeSchema(async (writer) => {
              await record(writer, await systemTables(writer), failed);
            });
          } catch (recordError) {
            throw new AggregateError([error, recordError], 'the failed change was not recorded', {
              cause: recordError,
            });
          }
        }
        throw error;
      }
    },
  };
}
