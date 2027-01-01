/** Checks records against their definitions and writes them completely or not at all. */
import { check, z } from '@web-app/validation';
import type { Access } from '../access/access.ts';
import type { Adapter, RecordId, RecordWriter } from '../database/adapter.ts';
import type { DefinitionCache } from '../metadata/cache.ts';
import type { Row, TableDefinition } from '../model/definition.ts';
import { SchemaError, ValidationError } from '../model/errors.ts';
import type { Filter } from '../model/filter.ts';
import { problems } from '../model/record-problems.ts';
import { draftRecords, forbidden } from './drafts.ts';
import type { WriteHooks } from './hooks.ts';
import { automatic, Inserter, replaced, type Created } from './inserts.ts';
import { inFields } from './refusals.ts';
import { MAX_RECORDS, targeted, type Target, type UpdateTarget } from './targets.ts';
import { refuseChanged, unchanged } from './unchanged.ts';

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

const object = z.record(z.string(), z.unknown());
const field = (name: string) => name;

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

/** Checked last, on what the database and the hooks have made of the records. */
async function requireAllowed(writer: RecordWriter, created: readonly Created[]): Promise<void> {
  for (const own of Map.groupBy(created, (c) => c.draft.definition.name).values()) {
    const [first] = own;
    if (first?.draft.grant.filter === undefined) continue;
    const made = own.map((c) => c.id);
    await requireMatch(writer, first.draft.definition, first.draft.grant.filter, made);
  }
}

export function createWriter(
  adapter: Adapter,
  definitions: DefinitionCache,
  hooks: WriteHooks = {},
): Writer {
  const definitionOf = async (table: string): Promise<TableDefinition> => {
    if (table.startsWith('sys_')) throw new SchemaError(`${table}: system tables are not written`);
    const definition = await definitions.get(table);
    if (definition === undefined) {
      throw new SchemaError(`${table}: no table with that name`, 'not_found');
    }
    return definition;
  };
  return {
    async create(table, records, access, actor = null) {
      const definition = await definitionOf(table);
      const drafts = await draftRecords(definition, records, definitionOf, access);
      return adapter.writeRecords(async (writer) => {
        const stamp = { actor, now: new Date().toISOString() };
        const created = await new Inserter(writer, hooks, stamp).insert(drafts);
        await requireAllowed(writer, created);
        return created.slice(0, drafts.length).map((c) => c.id);
      });
    },

    update: (table, target, input, access, actor = null) =>
      updateRecords({ adapter, definitionOf, hooks }, { table, target, input, access, actor }),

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
          throw inFields(error, definition, field);
        }
        await hooks.after?.({ table, action: 'delete', ids });
        return ids;
      });
    },
  };
}

interface Parts {
  readonly adapter: Adapter;
  readonly definitionOf: (table: string) => Promise<TableDefinition>;
  readonly hooks: WriteHooks;
}

interface Update {
  readonly table: string;
  readonly target: UpdateTarget;
  readonly input: unknown;
  readonly access: Access;
  readonly actor: number | null;
}

async function updateRecords(
  { adapter, definitionOf, hooks }: Parts,
  { table, target, input, access, actor }: Update,
): Promise<RecordId[]> {
  const definition = await definitionOf(table);
  const grant = await access(definition, 'update');
  const { expected, ...wanted } = target;
  const { readable, held } =
    expected === undefined
      ? { readable: [], held: new Map<string, Filter>() }
      : await unchanged(definition, wanted, expected, access);
  const filter: Filter = { and: [await targeted(definition, wanted, grant, access), ...readable] };
  const parsed = check(object, input);
  if (!parsed.ok || Object.keys(parsed.value).length === 0) {
    throw new ValidationError([], 'give the fields to change');
  }
  const found = [
    ...forbidden(definition, grant, parsed.value, field),
    ...problems(definition, parsed.value, field, { partial: true }),
  ];
  if (found.length > 0) throw new ValidationError(found);
  return adapter.writeRecords(async (writer) => {
    const event = { table, action: 'update', values: parsed.value } as const;
    const values: Row = await replaced(hooks, event, definition, field, { partial: true });
    const own = automatic(definition, 'update', { actor, now: new Date().toISOString() });
    let ids: RecordId[];
    try {
      const asRead: Filter = { and: [filter, ...held.values()] };
      ids = await writer.update(definition, asRead, { ...values, ...own });
    } catch (error) {
      throw inFields(error, definition, field);
    }
    if (ids.length === 0 && held.size > 0) await refuseChanged(writer, definition, filter, held);
    await hooks.after?.({ table, action: 'update', values, ids });
    if (grant.filter !== undefined) await requireMatch(writer, definition, grant.filter, ids);
    return ids;
  });
}
