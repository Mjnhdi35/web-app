/** Checks records against their definitions and writes them completely or not at all. */
import { check, z } from '@web-app/validation';
import {
  type FieldError,
  type Filter,
  namesOf,
  problems,
  type Row,
  SchemaError,
  type TableDefinition,
  ValidationError,
} from '@web-app/model';
import type { Adapter, RecordId, RecordWriter } from '@web-app/database';
import type { DefinitionCache } from '@web-app/metadata';
import { type Access, type Action, missingTable } from '@web-app/access';
import { type Draft, Drafting, draftRecords, forbidden } from './drafts.ts';
import type { WriteHooks } from './hooks.ts';
import { automatic, Inserter, replaced, type Created, type Stamp } from './inserts.ts';
import {
  lacking,
  type LinkRequest,
  linkRequest,
  type Removal,
  removalOf,
  requireLinkable,
  unlink,
} from './links.ts';
import { once } from './once.ts';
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
    /** Set by the caller to create once what is sent twice. */
    key?: unknown,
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

const withNested = (drafts: readonly Draft[]): Draft[] =>
  drafts.flatMap((draft) => [draft, ...withNested(draft.children)]);

type DefinitionOf = (table: string, access: Access, wanted: Action) => Promise<TableDefinition>;

export function createWriter(
  adapter: Adapter,
  definitions: DefinitionCache,
  hooks: WriteHooks = {},
): Writer {
  const definitionOf: DefinitionOf = async (table, access, wanted) => {
    if (table.startsWith('sys_')) throw new SchemaError(`${table}: system tables are not written`);
    const definition = await definitions.get(table);
    if (definition === undefined) throw missingTable(table, wanted, access);
    return definition;
  };
  return {
    async create(table, records, access, actor = null, key) {
      const nested = (name: string, wanted: Action) => definitionOf(name, access, wanted);
      const drafts = await draftRecords(await nested(table, 'create'), records, nested, access);
      return once(adapter, definitions, { key, actor, table, records }, async (writer) => {
        await requireLinkable(writer, withNested(drafts));
        const stamp = { actor, now: new Date().toISOString() };
        const created = await new Inserter(writer, hooks, stamp).insert(drafts);
        await requireAllowed(writer, created);
        return created.slice(0, drafts.length).map((c) => c.id);
      });
    },

    update: (table, target, input, access, actor = null) =>
      updateRecords({ adapter, definitionOf, hooks }, { table, target, input, access, actor }),

    async delete(table, target, access) {
      const definition = await definitionOf(table, access, 'delete');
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
  readonly definitionOf: DefinitionOf;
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
  const definition = await definitionOf(table, access, 'update');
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
  const { values: sent, links } = await linksApart(
    definition,
    parsed.value,
    (name, action) => definitionOf(name, access, action),
    access,
  );
  const found = [
    ...forbidden(definition, grant, sent, field),
    ...problems(definition, sent, field, { partial: true }),
  ];
  if (found.length > 0) throw new ValidationError(found);
  return adapter.writeRecords(async (writer) => {
    const stamp = { actor, now: new Date().toISOString() };
    await requireLinkable(
      writer,
      links.flatMap(({ add }) => add),
    );
    const event = { table, action: 'update', values: sent } as const;
    const values: Row = await replaced(hooks, event, definition, field, { partial: true });
    const row = { ...values, ...automatic(definition, 'update', stamp) };
    let ids: RecordId[];
    try {
      const asRead: Filter = { and: [filter, ...held.values()] };
      // With links alone there may be nothing to set.
      ids = await (Object.keys(row).length === 0
        ? writer.matching(definition, asRead)
        : writer.update(definition, asRead, row));
    } catch (error) {
      throw inFields(error, definition, field);
    }
    if (ids.length === 0 && held.size > 0) await refuseChanged(writer, definition, filter, held);
    await relink(writer, hooks, { links, ids, stamp });
    await hooks.after?.({ table, action: 'update', values, ids });
    if (grant.filter !== undefined) await requireMatch(writer, definition, grant.filter, ids);
    return ids;
  });
}

interface LinkChange {
  readonly request: LinkRequest;
  readonly add: readonly Draft[];
  readonly removal: Removal | undefined;
}

/** The fields of the record itself, and the links that are written beside them. */
async function linksApart(
  definition: TableDefinition,
  input: Row,
  definitionOf: (table: string, wanted: Action) => Promise<TableDefinition>,
  access: Access,
): Promise<{ readonly values: Row; readonly links: readonly LinkChange[] }> {
  const { relations } = namesOf(definition);
  const values: Record<string, unknown> = {};
  const links: LinkChange[] = [];
  const found: FieldError[] = [];
  const drafting = new Drafting(definitionOf, access);
  for (const [name, value] of Object.entries(input)) {
    const relation = relations.get(name);
    if (relation?.kind !== 'many_to_many') {
      values[name] = value;
      continue;
    }
    const request = linkRequest(relation, value, name);
    if ('message' in request) {
      found.push(request);
      continue;
    }
    const removal =
      request.remove.length === 0 ? undefined : await removalOf(request, definitionOf, access);
    links.push({ request, add: await drafting.links(request), removal });
  }
  found.push(...drafting.found);
  if (found.length > 0) throw new ValidationError(found);
  return { values, links };
}

async function relink(
  writer: RecordWriter,
  hooks: WriteHooks,
  {
    links,
    ids,
    stamp,
  }: {
    readonly links: readonly LinkChange[];
    readonly ids: readonly RecordId[];
    readonly stamp: Stamp;
  },
): Promise<void> {
  const asked = links.reduce((sum, { add }) => sum + add.length, 0);
  if (asked * ids.length > MAX_RECORDS) {
    throw new ValidationError([], `more than ${String(MAX_RECORDS)} links in one write`);
  }
  for (const { request, add, removal } of links) {
    for (const id of ids) {
      if (removal !== undefined) await unlink(writer, hooks, removal, id);
      const missing = await lacking(writer, request.relation, id, add);
      await requireAllowed(writer, await new Inserter(writer, hooks, stamp).insert(missing, id));
    }
  }
}
