/** Checks changes against the definitions and the data, and says what each step costs. */
import type { stepCosts } from '@web-app/validation';
import type { SchemaReader } from '../database/adapter.ts';
import {
  CHANGES,
  ENDPOINT_METHODS,
  ENDPOINTS,
  FIELDS,
  names,
  PERMISSIONS,
  RELATIONS,
  TABLES,
  USERS,
} from '../metadata/system-tables.ts';
import { checkValues, keepsStorage, sameType } from '../model/column-types.ts';
import { type ColumnModel, idColumn, type Row } from '../model/definition.ts';
import { SchemaError, ValidationError } from '../model/errors.ts';
import { filterColumns, renameColumns, storedColumnIds } from '../model/filter.ts';
import { problems } from '../model/record-problems.ts';
import {
  altered,
  type Change,
  modelOf,
  namesRecords,
  referenceSteps,
  type Requested,
} from './requests.ts';

/** What the database does with the existing records. */
export type Cost = (typeof stepCosts)[number];

export interface Step {
  readonly change: Change;
  readonly cost: Cost;
  readonly destructive: boolean;
  /** Records, or values in the column, that the step throws away or alters. */
  readonly lost: number;
}

export interface Plan {
  /** The schema version the plan was made from. */
  readonly baseVersion: number;
  readonly steps: readonly Step[];
  readonly destructive: boolean;
}

/** A column as it will be at this point of a plan, and where its values are now. */
interface Column {
  readonly origin: string | null;
  model: ColumnModel;
}

interface Constraint {
  readonly kind: 'primary_key' | 'unique' | 'foreign_key' | 'check';
  // Columns are held as objects, so a rename keeps the link.
  readonly columns: readonly Column[];
  /** The referenced table: its present name, or the planned table. */
  readonly target?: Table | string;
}

interface Table {
  readonly origin: string | null;
  readonly columns: Map<string, Column>;
  readonly constraints: Map<string, Constraint>;
  /** `plain`: the flag of one field says it all. */
  readonly indexes: Map<string, { readonly columns: readonly Column[]; readonly plain: boolean }>;
  readonly relations: Set<string>;
}

/** The id of the last change that was applied; 0 before the first. */
export async function readVersion(reader: SchemaReader): Promise<number> {
  const applied = await reader.latest(CHANGES, { status: 'applied' });
  return Number(applied?.['id'] ?? 0);
}

const records = (count: number) => `${String(count)} record(s)`;

const textTypes = new Set(['string', 'text']);

/** Whether a condition on the column means the same once every value is converted. */
function comparesAlike(from: ColumnModel, to: ColumnModel): boolean {
  if (keepsStorage(from, to) || (textTypes.has(from.type) && textTypes.has(to.type))) return true;
  if (to.type === 'bigint') return from.type === 'integer';
  // A decimal without a fixed scale rounds nothing.
  return (
    to.type === 'decimal' &&
    to.scale === null &&
    (from.type === 'integer' || from.type === 'bigint')
  );
}

/** The system tables a developer may add columns to. */
const takesColumns = new Set([USERS, TABLES, FIELDS]);

export async function buildPlan(
  reader: SchemaReader,
  changes: readonly Requested[],
): Promise<Plan> {
  const planned = new Map<string, Table | null>();
  let added = 0;

  const load = async (name: string): Promise<Table | null> => {
    const definition = await reader.loadTable(name);
    if (definition === undefined) return null;
    const columns = new Map(
      definition.columns.map((model) => [model.name, { origin: model.name, model }]),
    );
    const pick = (names: readonly string[]) => names.flatMap((column) => columns.get(column) ?? []);
    return {
      origin: name,
      columns,
      constraints: new Map(
        definition.constraints.map((c): [string, Constraint] => [
          c.name,
          {
            kind: c.kind,
            columns: pick(c.kind === 'check' ? filterColumns(c.condition) : c.columns),
            ...(c.kind === 'foreign_key' ? { target: c.references.table } : {}),
          },
        ]),
      ),
      indexes: new Map(
        definition.indexes.map((i) => {
          const columns = pick(i.columns.map((column) => column.name));
          const plain = i.columns.length === 1 && i.columns[0]?.descending === false;
          return [i.name, { columns, plain }];
        }),
      ),
      relations: new Set(definition.relations.map((r) => r.name)),
    };
  };

  const find = async (name: string): Promise<Table | null> => {
    const known = planned.get(name);
    if (known !== undefined) return known;
    const table = await load(name);
    planned.set(name, table);
    return table;
  };
  const existing = async (name: string): Promise<Table> => {
    const table = await find(name);
    if (table === null) throw new SchemaError(`${name}: no table with that name`, 'not_found');
    return table;
  };
  const free = async (name: string): Promise<void> => {
    for (const prefix of ['sys_', 'pg_']) {
      // PostgreSQL finds its own `pg_` tables before one of ours with the same name.
      if (name.startsWith(prefix)) {
        throw new SchemaError(`${name}: names with ${prefix} are reserved`);
      }
    }
    if ((await find(name)) !== null) throw new SchemaError(`${name}: the table already exists`);
  };
  const columnIn = (table: Table, tableName: string, column: string): Column => {
    const found = table.columns.get(column);
    if (found === undefined) throw new SchemaError(`${tableName}.${column}: no such column`);
    return found;
  };
  const changeable = (table: Table, tableName: string, column: string): Column => {
    const found = columnIn(table, tableName, column);
    if (found.model.identity) {
      throw new SchemaError(`${tableName}.${column}: the id column cannot be changed`);
    }
    return found;
  };
  // Columns and relations share one set of names, because a query uses both.
  const freeName = (table: Table, tableName: string, name: string) => {
    if (table.columns.has(name) || table.relations.has(name)) {
      throw new SchemaError(`${tableName}.${name}: the name already exists`);
    }
  };
  const indexed = (table: Table, column: Column) =>
    [...table.indexes.values()].some((i) => i.plain && i.columns[0] === column);
  const unrepeated = (table: Table, columns: readonly Column[], where: string) => {
    const [first] = columns;
    if (columns.length !== 1 || first === undefined) return;
    const unique = [...table.constraints.values()].some(
      (c) =>
        c.kind !== 'foreign_key' &&
        c.kind !== 'check' &&
        c.columns.length === 1 &&
        c.columns[0] === first,
    );
    if (unique) throw new SchemaError(`${where}: the column is unique already`);
  };
  const inForeignKey = (table: Table, column: Column) =>
    [...table.constraints.values()].some(
      (c) => c.kind === 'foreign_key' && c.columns.includes(column),
    );
  const pointsAt = (constraint: Constraint, table: Table) =>
    typeof constraint.target === 'string'
      ? constraint.target === table.origin
      : constraint.target === table;

  /** Records whose values would be repeated, by the data or by a new column's default. */
  const duplicates = async (table: Table, columns: readonly Column[]): Promise<void> => {
    const origins = columns.flatMap((c) => c.origin ?? []);
    if (table.origin === null) return;
    if (origins.length !== columns.length) {
      // A new column holds its default in every record, or nothing.
      const filled = columns.every((c) => c.origin === null && c.model.default !== null);
      const held = filled ? await reader.countRows(table.origin) : 0;
      if (held > 1)
        throw new SchemaError(`${records(held - 1)} repeat a value that must be unique`);
      return;
    }
    const count = await reader.countDuplicates(table.origin, origins);
    if (count > 0) throw new SchemaError(`${records(count)} repeat a value that must be unique`);
  };

  /** A table that other tables refer to cannot go. */
  const referencedBy = async (table: Table): Promise<string | undefined> => {
    if (table.origin !== null) {
      const [own] = await reader.find(TABLES, { name: table.origin });
      const id = Number(own?.['id']);
      for (const relation of await reader.find(RELATIONS, { target_table_id: id })) {
        const [field] = await reader.find(FIELDS, { id: Number(relation['field_id']) });
        const [source] = await reader.find(TABLES, { id: Number(field?.['table_id']) });
        const sourceName = String(source?.['name']);
        const loaded = [...planned.values()].find((t) => t?.origin === sourceName);
        const current = loaded ?? (await find(sourceName));
        if (
          current !== table &&
          current?.constraints.has(names.foreignKey(Number(relation['id'])))
        ) {
          return sourceName;
        }
      }
    }
    for (const [name, other] of planned) {
      const added = [...(other?.constraints ?? [])].some(
        ([key, c]) => key.startsWith('new:') && c.target === table,
      );
      if (other !== table && added) return name;
    }
    return undefined;
  };

  /** Removing or retyping it would change which records a role reaches. */
  const unfiltered = async (table: Table, column: Column, where: string): Promise<void> => {
    if (table.origin === null || column.origin === null) return;
    const [own] = await reader.find(TABLES, { name: table.origin });
    const tableId = Number(own?.['id']);
    const [record] = await reader.find(FIELDS, { table_id: tableId, name: column.origin });
    const permissions = await reader.find(PERMISSIONS, { table_id: tableId });
    if (permissions.some((p) => storedColumnIds(p['filter']).includes(record?.['id']))) {
      throw new SchemaError(`${where}: a permission filters on the column; change it first`);
    }
    for (const endpoint of await reader.find(ENDPOINTS, { table_id: tableId })) {
      const id = Number(endpoint['id']);
      const methods = await reader.find(ENDPOINT_METHODS, { endpoint_id: id });
      if (methods.some((m) => storedColumnIds(m['filter']).includes(record?.['id']))) {
        throw new SchemaError(`${where}: an endpoint filters on the column; change it first`);
      }
    }
  };

  /** The record writer sets these, and the tables that take own columns are not written by it. */
  const noAuto = (table: string, model: ColumnModel) => {
    if (takesColumns.has(table) && model.auto !== undefined) {
      const refused = table === USERS ? 'users take' : `${table} takes`;
      throw new SchemaError(`${table}.${model.name}: ${refused} no automatic field`);
    }
  };
  /** Stored values must pass what the field will ask of them. */
  const keptByRules = async (
    data: { readonly table: string; readonly column: string },
    from: ColumnModel,
    to: ColumnModel,
    where: string,
  ): Promise<void> => {
    if (to.format !== undefined && to.format !== from.format) {
      // The database cannot check a format as the core does.
      const held = await reader.countRows(data.table, data.column);
      if (held > 0) {
        throw new SchemaError(`${where}: a format needs an empty field; ${records(held)} hold one`);
      }
    }
    if (to.choices !== undefined) {
      const condition = { column: data.column, op: 'in', value: to.choices } as const;
      const failing = await reader.countFailing(data.table, condition);
      if (failing > 0) {
        throw new SchemaError(`${where}: ${records(failing)} hold none of the choices`);
      }
    }
  };

  /** Of the system tables only some take columns, and only their own are changed. */
  const ownColumnChange = async (change: Exclude<Change, { kind: 'create_table' }>) => {
    const refused = new SchemaError(`${change.table}: system tables cannot be changed`);
    if (!takesColumns.has(change.table)) throw refused;
    if (change.kind === 'add_column') return;
    const onColumn =
      change.kind === 'rename_column' ||
      change.kind === 'alter_column' ||
      change.kind === 'delete_column' ||
      change.kind === 'describe';
    if (!onColumn || change.column === undefined) throw refused;
    const { model } = columnIn(await existing(change.table), change.table, change.column);
    if (model.identity || model.is_system === true) {
      throw new SchemaError(`${change.table}.${model.name}: a system column cannot be changed`);
    }
  };
  /** The core adds records to these tables with only the columns it knows. */
  const fillable = (table: string, model: ColumnModel) => {
    if (takesColumns.has(table) && !model.is_nullable && model.default === null) {
      throw new SchemaError(`${table}.${model.name}: must be nullable or have a default`);
    }
  };

  /** The values of the columns a developer added to the table that holds the described record. */
  const ownValues = async (table: string, values: Row): Promise<void> => {
    const holder = await existing(table);
    const columns = [...holder.columns.values()]
      .map((column) => column.model)
      .filter((model) => !model.identity && model.is_system !== true);
    const own = { name: table, columns, constraints: [], indexes: [], relations: [] };
    const found = problems(own, values, (field) => `values.${field}`, { partial: true });
    if (found.length > 0) throw new ValidationError(found);
  };

  /** One at a time, because the target of a reference may be made earlier in the same plan. */
  const writtenOut = async function* (): AsyncGenerator<Change> {
    for (const change of changes) {
      if (change.kind === 'add_reference') {
        const target = await existing(change.target);
        yield* referenceSteps(change, columnIn(target, change.target, 'id').model.type);
      } else yield change;
    }
  };

  const steps: Step[] = [];
  const step = (change: Change, cost: Cost = 'instant', lost = 0, destructive = lost > 0) =>
    steps.push({ change, cost, destructive, lost });

  for await (const change of writtenOut()) {
    if (change.kind !== 'create_table' && change.table.startsWith('sys_')) {
      await ownColumnChange(change);
    }
    // A foreign key into a system table could cascade or block where no preview counts it.
    const other =
      change.kind === 'add_relation'
        ? change.target
        : change.kind === 'add_many_to_many'
          ? change.through
          : undefined;
    if (other?.startsWith('sys_')) {
      throw new SchemaError(`${other}: relations cannot reach system tables`);
    }
    switch (change.kind) {
      case 'create_table': {
        await free(change.table);
        const id: Column = {
          origin: null,
          model: idColumn(change.idType),
        };
        const table: Table = {
          origin: null,
          columns: new Map([['id', id]]),
          constraints: new Map([['new:pkey', { kind: 'primary_key', columns: [id] }]]),
          indexes: new Map(),
          relations: new Set(),
        };
        for (const spec of change.columns) {
          freeName(table, change.table, spec.name);
          table.columns.set(spec.name, { origin: null, model: modelOf(spec) });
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
        const source = await referencedBy(table);
        if (source !== undefined) {
          throw new SchemaError(
            `${change.table}: ${source} refers to it; drop that relation first`,
          );
        }
        const lost = table.origin === null ? 0 : await reader.countRows(table.origin);
        planned.set(change.table, null);
        step(change, 'instant', lost, true);
        break;
      }
      case 'add_column': {
        const table = await existing(change.table);
        const model = modelOf(change.column);
        freeName(table, change.table, model.name);
        fillable(change.table, model);
        noAuto(change.table, model);
        const holdsRecords = table.origin !== null && (await reader.countRows(table.origin)) > 0;
        if (holdsRecords && !model.is_nullable && model.default === null) {
          throw new SchemaError(
            `${change.table}.${model.name}: a required column needs a default while there are records`,
          );
        }
        table.columns.set(model.name, { origin: null, model });
        step(change);
        break;
      }
      case 'describe': {
        const table = await existing(change.table);
        if (change.column !== undefined) changeable(table, change.table, change.column);
        if (change.values !== undefined) {
          await ownValues(change.column === undefined ? TABLES : FIELDS, change.values);
        }
        if (typeof change.displayColumn === 'string') {
          const { model } = columnIn(table, change.table, change.displayColumn);
          if (!namesRecords(model)) {
            throw new SchemaError(
              `${change.table}.${model.name}: records are named by a string or text field`,
            );
          }
        }
        step(change);
        break;
      }
      case 'rename_column': {
        const table = await existing(change.table);
        const column = changeable(table, change.table, change.column);
        freeName(table, change.table, change.to);
        table.columns.delete(change.column);
        column.model = { ...column.model, name: change.to };
        table.columns.set(change.to, column);
        step(change);
        break;
      }
      case 'delete_column': {
        const table = await existing(change.table);
        const column = changeable(table, change.table, change.column);
        const users = [
          ...[...table.constraints.values()].map((c) => c.columns),
          ...[...table.indexes.values()].map((i) => i.columns),
        ];
        if (users.some((columns) => columns.includes(column))) {
          throw new SchemaError(
            `${change.table}.${change.column}: a constraint or index uses the column; drop it first`,
          );
        }
        await unfiltered(table, column, `${change.table}.${change.column}`);
        const lost =
          table.origin === null || column.origin === null
            ? 0
            : await reader.countRows(table.origin, column.origin);
        table.columns.delete(change.column);
        step(change, 'instant', lost, true);
        break;
      }
      case 'alter_column': {
        const table = await existing(change.table);
        const column = changeable(table, change.table, change.column);
        const from = column.model;
        const to = altered(from, change);
        fillable(change.table, to);
        const where = `${change.table}.${change.column}`;
        const retyped = !sameType(from, to);
        if (retyped && inForeignKey(table, column)) {
          throw new SchemaError(`${where}: a relation uses the column`);
        }
        if (retyped) await unfiltered(table, column, where);
        const inCheck = [...table.constraints.values()].some(
          (c) => c.kind === 'check' && c.columns.includes(column),
        );
        if (retyped && inCheck && !comparesAlike(from, to)) {
          throw new SchemaError(`${where}: a check uses the column; drop it first`);
        }
        let lost = 0;
        const data =
          table.origin !== null && column.origin !== null
            ? { table: table.origin, column: column.origin }
            : undefined;
        if (data && from.is_nullable && !to.is_nullable) {
          const empty =
            (await reader.countRows(data.table)) -
            (await reader.countRows(data.table, data.column));
          if (empty > 0) throw new SchemaError(`${where}: ${records(empty)} have no value`);
        }
        if (data && retyped) {
          const { invalid, lossy } = await reader.countConversions(data.table, data.column, to);
          if (invalid > 0) {
            throw new SchemaError(`${where}: ${String(invalid)} value(s) do not convert`);
          }
          lost = lossy;
        }
        if (data) {
          await keptByRules(data, from, to, where);
          for (const [bound, op, side] of [
            [to.min, 'gte', 'below'],
            [to.max, 'lte', 'above'],
          ] as const) {
            if (bound === undefined) continue;
            const condition = { column: data.column, op, value: bound };
            const failing = await reader.countFailing(data.table, condition);
            if (failing > 0) {
              throw new SchemaError(`${where}: ${records(failing)} are ${side} ${String(bound)}`);
            }
          }
        }
        column.model = to;
        const scans = from.is_nullable && !to.is_nullable;
        step(change, keepsStorage(from, to) ? (scans ? 'scan' : 'instant') : 'rewrite', lost);
        break;
      }
      case 'add_constraint': {
        const table = await existing(change.table);
        const { constraint } = change;
        const names =
          constraint.kind === 'unique' ? constraint.columns : filterColumns(constraint.condition);
        const columns = names.map((name) => columnIn(table, change.table, name));
        if (constraint.kind === 'unique') {
          unrepeated(table, columns, change.table);
          await duplicates(table, columns);
        } else {
          checkValues(constraint.condition, (name) => columnIn(table, change.table, name).model);
          const origins = new Map(columns.map((c) => [c.model.name, c.origin]));
          if (table.origin !== null && columns.every((c) => c.origin !== null)) {
            const present = renameColumns(constraint.condition, (n) => origins.get(n) ?? n);
            const failing = await reader.countFailing(table.origin, present);
            if (failing > 0) throw new SchemaError(`${records(failing)} break the check`);
          }
        }
        added += 1;
        table.constraints.set(`new:${String(added)}`, { kind: constraint.kind, columns });
        step(change, 'scan');
        break;
      }
      case 'drop_constraint': {
        const table = await existing(change.table);
        const constraint = table.constraints.get(change.constraint);
        if (constraint === undefined) {
          throw new SchemaError(`${change.table}: no constraint ${change.constraint}`);
        }
        if (constraint.kind === 'primary_key') {
          throw new SchemaError(`${change.table}: the primary key cannot be dropped`);
        }
        table.constraints.delete(change.constraint);
        step(change);
        break;
      }
      case 'add_index': {
        const table = await existing(change.table);
        const columns = change.columns.map((c) => columnIn(table, change.table, c.name));
        const [first] = columns;
        const plain = columns.length === 1 && change.columns[0]?.descending === false;
        if (plain && first !== undefined && (first.model.identity || indexed(table, first))) {
          throw new SchemaError(`${change.table}: the column is indexed already`);
        }
        added += 1;
        table.indexes.set(`new:${String(added)}`, { columns, plain });
        step(change, 'scan');
        break;
      }
      case 'drop_index': {
        const table = await existing(change.table);
        if (!table.indexes.delete(change.index)) {
          throw new SchemaError(`${change.table}: no index ${change.index}`);
        }
        step(change);
        break;
      }
      case 'add_relation': {
        const table = await existing(change.table);
        const target = await existing(change.target);
        const column = changeable(table, change.table, change.column);
        const where = `${change.table}.${change.column}`;
        const { type } = columnIn(target, change.target, 'id').model;
        if (column.model.type !== type) {
          throw new SchemaError(
            `${where}: a relation to ${change.target} needs a column of type ${type}`,
          );
        }
        if (inForeignKey(table, column)) {
          throw new SchemaError(`${where}: the column already has a relation`);
        }
        if (change.onDelete === 'set_null' && !column.model.is_nullable) {
          throw new SchemaError(`${where}: set_null needs a column that may be empty`);
        }
        freeName(table, change.table, change.name);
        table.relations.add(change.name);
        if (change.reverseName !== undefined) {
          freeName(target, change.target, change.reverseName);
          target.relations.add(change.reverseName);
        }
        if (table.origin !== null && column.origin !== null) {
          const orphans =
            target.origin === null
              ? await reader.countRows(table.origin, column.origin)
              : await reader.countOrphans(table.origin, column.origin, target.origin);
          if (orphans > 0) {
            throw new SchemaError(`${where}: ${records(orphans)} point at no ${change.target}`);
          }
        }
        added += 1;
        const key = `new:${String(added)}`;
        table.constraints.set(key, { kind: 'foreign_key', columns: [column], target });
        if (!indexed(table, column)) table.indexes.set(key, { columns: [column], plain: true });
        step(change, 'scan');
        break;
      }
      case 'add_many_to_many': {
        const table = await existing(change.table);
        const through = await existing(change.through);
        const foreignKeyOn = (name: string) => {
          const column = columnIn(through, change.through, name);
          const found = [...through.constraints.values()].find(
            (c) => c.kind === 'foreign_key' && c.columns[0] === column,
          );
          if (found === undefined) {
            throw new SchemaError(`${change.through}.${name}: the column has no relation`);
          }
          return found;
        };
        if (!pointsAt(foreignKeyOn(change.column), table)) {
          throw new SchemaError(
            `${change.through}.${change.column} does not refer to ${change.table}`,
          );
        }
        const second = foreignKeyOn(change.targetColumn);
        freeName(table, change.table, change.name);
        table.relations.add(change.name);
        if (change.reverseName !== undefined) {
          const target =
            typeof second.target === 'string' ? await existing(second.target) : second.target;
          if (target === undefined) throw new SchemaError(`${change.through}: no target`);
          freeName(target, change.through, change.reverseName);
          target.relations.add(change.reverseName);
        }
        step(change);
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
