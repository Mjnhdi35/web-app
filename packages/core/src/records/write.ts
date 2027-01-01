/** Checks records against their definitions and writes them completely or not at all. */
import { randomUUIDv7 } from 'node:crypto';
import { check, fits, ruleProblem, z } from '@web-app/validation';
import { narrowed, type Access, type Grant } from '../security/access.ts';
import { namesOf } from '../schema/names.ts';
import type { Adapter, RecordId, RecordWriter } from '../database/adapter.ts';
import { condition } from '../changes/requests.ts';
import { checkValues } from '../schema/column-types.ts';
import type { DefinitionCache } from '../schema/cache.ts';
import {
  AdapterError,
  SchemaError,
  ValidationError,
  type AdapterErrorKind,
  type FieldError,
} from '../errors.ts';
import {
  countConditions,
  filterColumns,
  MAX_CONDITIONS,
  tooManyConditions,
  type Filter,
} from './filter.ts';
import type { ColumnModel, IdType, Row, TableDefinition } from '../schema/types.ts';

const MAX_RECORDS = 1000;
const MAX_DEPTH = 3;

export type Target = { readonly ids: readonly RecordId[] } | { readonly filter: Filter };

/** `expected` holds what the caller last read; the update is refused when it has changed. */
export type UpdateTarget = Target & { readonly expected?: unknown };

export interface WriteEvent {
  readonly table: string;
  readonly action: 'create' | 'update' | 'delete';
  readonly values?: Row | undefined;
  readonly ids?: readonly RecordId[] | undefined;
}

/** Run inside the transaction of the write, so a thrown error undoes all of it. */
export interface WriteHooks {
  /** The values returned replace the given ones and are checked again. */
  readonly before?: (event: WriteEvent) => Row | undefined | Promise<Row | undefined>;
  readonly after?: (event: WriteEvent) => void | Promise<void>;
}

export interface Writer {
  /** `actor` is the id of the user who writes; null when it is no user. */
  create(
    table: string,
    records: readonly unknown[],
    access: Access,
    actor?: number | null,
  ): Promise<RecordId[]>;
  update(
    table: string,
    target: UpdateTarget,
    values: unknown,
    access: Access,
    actor?: number | null,
  ): Promise<RecordId[]>;
  delete(table: string, target: Target, access: Access): Promise<RecordId[]>;
}

const targetSchema = z.union([
  z.strictObject({
    ids: z
      .array(z.union([z.int(), z.uuid()]))
      .min(1)
      .max(MAX_RECORDS),
  }),
  z.strictObject({ filter: condition }),
]);
const object = z.record(z.string(), z.unknown());

/** Whether a record still holds a value in the form the API gave it. */
function holds(column: ColumnModel, value: unknown): Filter {
  const { name, type } = column;
  if (value === null) return { column: name, op: 'is_null', value: true };
  const given = type === 'json' ? JSON.stringify(value) : value;
  if (typeof given !== 'string' && typeof given !== 'number' && typeof given !== 'boolean') {
    throw new ValidationError([{ path: name, message: `must be of type ${type}` }]);
  }
  const equal = { column: name, op: 'eq', value: given } as const;
  checkValues(equal, () => column);
  if (type !== 'datetime' || typeof given !== 'string') return equal;
  // A time is read to the millisecond, and the database may hold more.
  const from = new Date(given);
  return {
    and: [
      { column: name, op: 'gte', value: from.toISOString() },
      { column: name, op: 'lt', value: new Date(from.getTime() + 1).toISOString() },
    ],
  };
}

/** Names the fields that changed since they were read; a record that is gone is no conflict. */
async function refuseChanged(
  writer: RecordWriter,
  definition: TableDefinition,
  filter: Filter,
  held: ReadonlyMap<string, Filter>,
): Promise<void> {
  if ((await writer.matching(definition, filter)).length === 0) return;
  const fields: FieldError[] = [];
  for (const [path, condition] of held) {
    const same = await writer.matching(definition, { and: [filter, condition] });
    if (same.length === 0) fields.push({ path, message: 'was changed since it was read' });
  }
  throw new SchemaError('the record was changed since it was read', 'conflict', fields);
}

/** Fields the caller may not write are answered like fields that do not exist. */
function forbidden(
  definition: TableDefinition,
  grant: Grant,
  values: Row,
  path: (field: string) => string,
): FieldError[] {
  const { fields } = grant;
  if (fields === undefined) return [];
  return definition.columns
    .filter((c) => Object.hasOwn(values, c.name) && c.name !== 'id' && !fields.has(c.name))
    .map((c) => ({ path: path(c.name), message: 'no such field' }));
}

interface Draft {
  readonly definition: TableDefinition;
  /** What the caller may do with this table. */
  readonly grant: Grant;
  readonly values: Row;
  readonly path: string;
  /** The column that receives the id of the record this one was nested in. */
  readonly parentColumn?: string;
  readonly children: Draft[];
}

const identifiedBy = (definition: TableDefinition): IdType =>
  definition.columns.some((c) => c.identity && c.type === 'uuid') ? 'uuid' : 'integer';

/** Problems with the values of one record; `partial` for an update. */
export function problems(
  definition: TableDefinition,
  values: Row,
  path: (field: string) => string,
  { partial = false, parentColumn = '' } = {},
): FieldError[] {
  const found: FieldError[] = [];
  const report = (field: string, message: string) => found.push({ path: path(field), message });
  for (const [field, value] of Object.entries(values)) {
    const column = namesOf(definition).columns.get(field);
    if (column === undefined) report(field, 'no such field');
    else if (column.identity && column.type !== 'uuid') report(field, 'is set by the database');
    else if (column.identity && partial) report(field, 'cannot be changed');
    else if (column.auto !== undefined) report(field, 'is set by the server');
    else if (field === parentColumn) report(field, 'is set by the relation');
    else if (value === null) {
      if (!column.is_nullable) report(field, 'may not be empty');
    } else if (!fits(column, value)) {
      const limit = column.length === null ? '' : ` of at most ${String(column.length)} characters`;
      report(field, `must be of type ${column.type}${limit}`);
    } else {
      const refusal = ruleProblem(column, value);
      if (refusal !== undefined) report(field, refusal);
    }
  }
  if (!partial) {
    for (const c of definition.columns) {
      const supplied = c.identity || c.is_nullable || c.default !== null || c.name === parentColumn;
      if (!supplied && values[c.name] === undefined) report(c.name, 'is required');
    }
  }
  return found;
}

/** Matched in parts, because a query takes a limited number of parameters. */
async function requireMatch(
  writer: RecordWriter,
  definition: TableDefinition,
  filter: Filter,
  ids: readonly RecordId[],
): Promise<void> {
  for (let start = 0; start < ids.length; start += MAX_RECORDS) {
    const part = ids.slice(start, start + MAX_RECORDS);
    const found = await writer.matching(definition, {
      and: [{ column: 'id', op: 'in', value: part }, filter],
    });
    if (found.length < part.length) {
      throw new SchemaError(
        `${definition.name}: the record would be outside what you may write`,
        'forbidden',
      );
    }
  }
}

/** The other kinds are the server's failures, not a mistake in what was sent. */
const causedByValues = new Set<AdapterErrorKind>([
  'duplicate_value',
  'missing_reference',
  'value_required',
  'check_failed',
  'invalid_value',
]);

/** The values the server sets itself (ADR 0021); an update leaves the creation alone. */
function automatic(
  definition: TableDefinition,
  action: 'create' | 'update',
  actor: number | null,
  now: string,
): Row {
  return Object.fromEntries(
    definition.columns.flatMap(({ name, auto }) => {
      if (auto === undefined || (action === 'update' && auto.startsWith('created'))) return [];
      return [[name, auto.endsWith('_at') ? now : actor]];
    }),
  );
}

/** Database rules are only known to the database; say which fields they cover. */
function inFields(
  error: unknown,
  definition: TableDefinition,
  path: (field: string) => string,
): unknown {
  if (!(error instanceof AdapterError) || !causedByValues.has(error.kind)) return error;
  const constraint = definition.constraints.find((c) => c.name === error.constraint);
  const index = definition.indexes.find((i) => i.name === error.constraint);
  let columns: readonly string[] = error.column === undefined ? [] : [error.column];
  if (constraint?.kind === 'check') columns = filterColumns(constraint.condition);
  else if (constraint !== undefined) columns = constraint.columns;
  else if (index !== undefined) columns = index.columns.map((c) => c.name);
  if (columns.length > 0) {
    return new ValidationError(columns.map((c) => ({ path: path(c), message: error.message })));
  }
  if (error.kind === 'missing_reference') {
    return new ValidationError([], 'a record is still referred to by another one');
  }
  return new ValidationError([], error.message);
}

export function createWriter(
  adapter: Adapter,
  definitions: DefinitionCache,
  hooks: WriteHooks = {},
): Writer {
  const definitionOf = async (table: string): Promise<TableDefinition> => {
    if (table.startsWith('sys_')) throw new SchemaError(`${table}: system tables are not written`);
    const definition = await definitions.get(table);
    if (definition === undefined)
      throw new SchemaError(`${table}: no table with that name`, 'not_found');
    return definition;
  };

  /** Checks a record and the records nested in it, collecting every problem. */
  const draft = async (
    definition: TableDefinition,
    input: unknown,
    path: string,
    found: FieldError[],
    budget: { left: number },
    depth: number,
    access: Access,
    parentColumn?: string,
  ): Promise<Draft | undefined> => {
    const grant = await access(definition, 'create');
    if (budget.left-- <= 0) {
      throw new ValidationError([], `more than ${String(MAX_RECORDS)} records in one write`);
    }
    const parsed = check(object, input);
    if (!parsed.ok) {
      found.push({ path, message: 'must be a record' });
      return undefined;
    }
    const values: Record<string, unknown> = {};
    const children: Draft[] = [];
    for (const [field, value] of Object.entries(parsed.value)) {
      const relation = namesOf(definition).relations.get(field);
      if (relation === undefined) {
        values[field] = value;
      } else if (relation.kind !== 'one_to_many' || !Array.isArray(value) || depth >= MAX_DEPTH) {
        const message = 'only a list of records of a one-to-many relation can be nested';
        found.push({ path: `${path}.${field}`, message });
      } else {
        const target = await definitionOf(relation.target);
        for (const [index, item] of value.entries()) {
          const child = await draft(
            target,
            item,
            `${path}.${field}.${String(index)}`,
            found,
            budget,
            depth + 1,
            access,
            relation.targetColumn,
          );
          if (child !== undefined) children.push(child);
        }
      }
    }
    const options = parentColumn === undefined ? {} : { parentColumn };
    found.push(...forbidden(definition, grant, values, (f) => `${path}.${f}`));
    found.push(...problems(definition, values, (f) => `${path}.${f}`, options));
    return { definition, grant, values, path, children, ...options };
  };

  /** Lets a hook replace the values, and checks what it returns. */
  const before = async (
    event: WriteEvent,
    definition: TableDefinition,
    path: (field: string) => string,
    options: { partial?: boolean; parentColumn?: string },
  ): Promise<Row> => {
    const replaced = await hooks.before?.(event);
    if (replaced === undefined) return event.values ?? {};
    const found = problems(definition, replaced, path, options);
    if (found.length > 0) throw new ValidationError(found);
    return replaced;
  };

  interface Pending {
    readonly draft: Draft;
    /** The record this one is nested in, once that has been inserted. */
    readonly parentId?: RecordId;
  }

  interface Created {
    readonly draft: Draft;
    readonly id: RecordId;
  }

  interface Stamp {
    readonly actor: number | null;
    readonly now: string;
  }

  const pathIn = (draft: Draft) => (name: string) => `${draft.path}.${name}`;

  /** Records of one table in one statement, with their hooks before and after it. */
  const insertTogether = async (
    writer: RecordWriter,
    definition: TableDefinition,
    records: readonly Pending[],
    stamp: Stamp,
  ): Promise<Created[]> => {
    const table = definition.name;
    const prepared: { draft: Draft; id: string | undefined; values: Row; row: Row }[] = [];
    // Ids made in one millisecond are in no order; sorted, they follow the order of the records.
    const fresh =
      identifiedBy(definition) === 'uuid' ? records.map(() => randomUUIDv7()).sort() : [];
    for (const [index, { draft: record, parentId }] of records.entries()) {
      const { parentColumn } = record;
      const values = await before(
        { table, action: 'create', values: record.values },
        definition,
        pathIn(record),
        parentColumn === undefined ? {} : { parentColumn },
      );
      const link = parentColumn === undefined ? {} : { [parentColumn]: parentId };
      const own = automatic(definition, 'create', stamp.actor, stamp.now);
      const given = values['id'];
      // Lower case is the form the database gives back.
      const id = typeof given === 'string' ? given.toLowerCase() : fresh[index];
      const named = id === undefined ? {} : { id };
      prepared.push({ draft: record, id, values, row: { ...values, ...own, ...link, ...named } });
    }
    let numbers: readonly RecordId[];
    try {
      numbers = await writer.insertMany(
        definition,
        prepared.map(({ row }) => row),
      );
    } catch (error) {
      const at = error instanceof AdapterError ? (error.row ?? 0) : 0;
      const failed = prepared[at]?.draft;
      if (failed === undefined) throw error;
      // Told apart from a wrong value: whoever sends a record again learns that it was saved.
      if (error instanceof AdapterError && error.kind === 'duplicate_value') {
        const broken = definition.constraints.find((c) => c.name === error.constraint);
        if (broken?.kind === 'primary_key') {
          throw new SchemaError(`${failed.path}: a record with this id exists`, 'conflict');
        }
      }
      throw inFields(error, definition, pathIn(failed));
    }
    const created: Created[] = [];
    for (const [index, { draft: record, id: own, values }] of prepared.entries()) {
      const id = own ?? numbers[index];
      if (id === undefined) throw new Error(`${table}: the database returned too few ids`);
      await hooks.after?.({ table, action: 'create', values, ids: [id] });
      created.push({ draft: record, id });
    }
    return created;
  };

  /**
   * Inserts level by level, because a nested record refers to the one around it.
   * The records given come first and in their order.
   */
  const insertAll = async (
    writer: RecordWriter,
    drafts: readonly Draft[],
    stamp: Stamp,
  ): Promise<Created[]> => {
    const created: Created[] = [];
    let level: Pending[] = drafts.map((record) => ({ draft: record }));
    while (level.length > 0) {
      const next: Pending[] = [];
      for (const records of Map.groupBy(level, (p) => p.draft.definition.name).values()) {
        const [first] = records;
        if (first === undefined) continue;
        for (const made of await insertTogether(writer, first.draft.definition, records, stamp)) {
          created.push(made);
          next.push(...made.draft.children.map((child) => ({ draft: child, parentId: made.id })));
        }
      }
      level = next;
    }
    return created;
  };

  /**
   * The records an update or delete may touch. A filter of the caller tells which records
   * hold a value, so it needs read access and stays within what may be read.
   */
  const targeted = async (
    definition: TableDefinition,
    target: Target,
    grant: Grant,
    access: Access,
  ): Promise<Filter> => {
    const read = 'filter' in target ? await access(definition, 'read') : undefined;
    const asked = filterOf(read ? narrowed(definition, read) : definition, target);
    const parts = [asked, grant.filter, read?.filter].filter((part) => part !== undefined);
    return { and: parts };
  };

  /** One condition per expected field. They tell what a record holds, so they need read access. */
  const unchanged = async (
    definition: TableDefinition,
    target: Target,
    expected: unknown,
    access: Access,
  ): Promise<{ readable: Filter[]; held: Map<string, Filter> }> => {
    const parsed = check(object, expected);
    if (!parsed.ok || !('ids' in target) || target.ids.length !== 1) {
      throw new ValidationError([], 'give the expected fields with the id of one record');
    }
    const read = await access(definition, 'read');
    const { columns } = narrowed(definition, read);
    const held = new Map<string, Filter>();
    for (const [name, value] of Object.entries(parsed.value)) {
      const column = columns.find((c) => c.name === name);
      if (column === undefined) {
        throw new ValidationError([{ path: name, message: 'no such field' }]);
      }
      held.set(name, holds(column, value));
    }
    return { readable: read.filter === undefined ? [] : [read.filter], held };
  };

  const filterOf = (definition: TableDefinition, target: Target): Filter => {
    const parsed = check(targetSchema, target);
    if (!parsed.ok) {
      throw new ValidationError([], 'give the ids of the records, or a filter');
    }
    if ('ids' in parsed.value) {
      const { ids } = parsed.value;
      const type = identifiedBy(definition);
      if (ids.some((id) => (typeof id === 'string') !== (type === 'uuid'))) {
        throw new ValidationError([], `the ids of ${definition.name} are of type ${type}`);
      }
      return { column: 'id', op: 'in', value: ids };
    }
    if (countConditions(parsed.value.filter) > MAX_CONDITIONS) {
      throw new ValidationError([], tooManyConditions);
    }
    checkValues(parsed.value.filter, (name) => {
      const column = definition.columns.find((c) => c.name === name);
      if (column === undefined)
        throw new ValidationError([{ path: name, message: 'no such field' }]);
      return column;
    });
    return parsed.value.filter;
  };

  return {
    async create(table, records, access, actor = null) {
      const definition = await definitionOf(table);
      if (records.length === 0 || records.length > MAX_RECORDS) {
        throw new ValidationError([], `give 1 to ${String(MAX_RECORDS)} records`);
      }
      const found: FieldError[] = [];
      const budget = { left: MAX_RECORDS };
      const drafts: Draft[] = [];
      for (const [index, input] of records.entries()) {
        const checked = await draft(definition, input, String(index), found, budget, 1, access);
        if (checked !== undefined) drafts.push(checked);
      }
      if (found.length > 0) throw new ValidationError(found);
      return adapter.writeRecords(async (writer) => {
        const stamp = { actor, now: new Date().toISOString() };
        const created = await insertAll(writer, drafts, stamp);
        const ids = created.slice(0, drafts.length).map((c) => c.id);
        // Checked last, on what the database and the hooks have made of the records.
        for (const [, own] of Map.groupBy(created, (c) => c.draft.definition.name)) {
          const [first] = own;
          if (first?.draft.grant.filter === undefined) continue;
          const made = own.map((c) => c.id);
          await requireMatch(writer, first.draft.definition, first.draft.grant.filter, made);
        }
        return ids;
      });
    },

    async update(table, target, input, access, actor = null) {
      const definition = await definitionOf(table);
      const grant = await access(definition, 'update');
      const { expected, ...wanted } = target;
      const { readable, held } =
        expected === undefined
          ? { readable: [], held: new Map<string, Filter>() }
          : await unchanged(definition, wanted, expected, access);
      const filter: Filter = {
        and: [await targeted(definition, wanted, grant, access), ...readable],
      };
      const parsed = check(object, input);
      if (!parsed.ok || Object.keys(parsed.value).length === 0) {
        throw new ValidationError([], 'give the fields to change');
      }
      const field = (name: string) => name;
      const found = [
        ...forbidden(definition, grant, parsed.value, field),
        ...problems(definition, parsed.value, field, { partial: true }),
      ];
      if (found.length > 0) throw new ValidationError(found);
      return adapter.writeRecords(async (writer) => {
        const event = { table, action: 'update', values: parsed.value } as const;
        const values = await before(event, definition, field, { partial: true });
        let ids: RecordId[];
        try {
          const own = automatic(definition, 'update', actor, new Date().toISOString());
          const asRead: Filter = { and: [filter, ...held.values()] };
          ids = await writer.update(definition, asRead, { ...values, ...own });
        } catch (error) {
          throw inFields(error, definition, field);
        }
        if (ids.length === 0 && held.size > 0)
          await refuseChanged(writer, definition, filter, held);
        await hooks.after?.({ table, action: 'update', values, ids });
        if (grant.filter !== undefined) {
          await requireMatch(writer, definition, grant.filter, ids);
        }
        return ids;
      });
    },

    async delete(table, target, access) {
      const definition = await definitionOf(table);
      const grant = await access(definition, 'delete');
      const filter = await targeted(definition, target, grant, access);
      return adapter.writeRecords(async (writer) => {
        await hooks.before?.({ table, action: 'delete' });
        let ids: RecordId[];
        try {
          ids = await writer.delete(definition, filter);
        } catch (error) {
          throw inFields(error, definition, (name) => name);
        }
        await hooks.after?.({ table, action: 'delete', ids });
        return ids;
      });
    },
  };
}
