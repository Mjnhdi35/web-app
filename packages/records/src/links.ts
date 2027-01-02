/** The links of a many-to-many relation, written as records of its junction table. */
import { check, fits, z } from '@web-app/validation';
import {
  type FieldError,
  type Filter,
  type RelationModel,
  type TableDefinition,
  ValidationError,
} from '@web-app/model';
import type { RecordId, RecordWriter } from '@web-app/database';
import type { Access, Action } from '@web-app/access';
import type { Draft } from './drafts.ts';
import type { WriteHooks } from './hooks.ts';
import { MAX_RECORDS } from './targets.ts';

type ManyToMany = Extract<RelationModel, { kind: 'many_to_many' }>;
type DefinitionOf = (table: string, wanted: Action) => Promise<TableDefinition>;

const ids = z
  .array(z.union([z.int(), z.uuid()]))
  .max(MAX_RECORDS)
  .default([]);
const asked = z.strictObject({ add: ids, remove: ids });

export interface LinkRequest {
  readonly relation: ManyToMany;
  readonly path: string;
  /** Each once, in the order given. */
  readonly add: readonly RecordId[];
  readonly remove: readonly RecordId[];
}

export function linkRequest(
  relation: ManyToMany,
  value: unknown,
  path: string,
): LinkRequest | FieldError {
  const parsed = check(asked, value);
  if (!parsed.ok) return { path, message: 'give the ids of records to add, remove or both' };
  const { add, remove } = parsed.value;
  return { relation, path, add: [...new Set(add)], remove: [...new Set(remove)] };
}

/** What a record to be linked must be, for the caller who links it. */
export interface Linked {
  readonly target: TableDefinition;
  readonly filter: Filter | undefined;
  readonly id: RecordId;
}

/** A caller links only records it may read. */
export async function linkable(
  relation: ManyToMany,
  definitionOf: DefinitionOf,
  access: Access,
): Promise<Omit<Linked, 'id'>> {
  const target = await definitionOf(relation.target, 'read');
  return { target, filter: (await access(target, 'read')).filter };
}

/** One answer for a record that is not there and one the caller may not see. */
export async function requireLinkable(
  writer: RecordWriter,
  drafts: readonly Draft[],
): Promise<void> {
  const wanted = drafts.flatMap(({ linked, path }) => (linked ? [{ ...linked, path }] : []));
  const found: FieldError[] = [];
  for (const own of Map.groupBy(wanted, ({ target }) => target.name).values()) {
    const [first] = own;
    if (first === undefined) continue;
    const named: Filter = { column: 'id', op: 'in', value: [...new Set(own.map(({ id }) => id))] };
    const seen = new Set(
      await writer.matching(
        first.target,
        first.filter === undefined ? named : { and: [named, first.filter] },
      ),
    );
    for (const { id, path } of own) {
      const stored = typeof id === 'string' ? id.toLowerCase() : id;
      if (!seen.has(stored)) found.push({ path, message: 'no such record' });
    }
  }
  if (found.length > 0) throw new ValidationError(found);
}

const pair = ({ column, targetColumn }: ManyToMany, from: RecordId, to: readonly RecordId[]) =>
  [
    { column, op: 'eq', value: from },
    { column: targetColumn, op: 'in', value: to },
  ] satisfies Filter[];

/** The links a record lacks: one that exists already is what was asked for. */
export async function lacking(
  writer: RecordWriter,
  relation: ManyToMany,
  from: RecordId,
  drafts: readonly Draft[],
): Promise<Draft[]> {
  const exists = async (own: readonly Draft[]) => {
    const [first] = own;
    if (first === undefined) return false;
    const to = own.flatMap(({ linked }) => (linked ? [linked.id] : []));
    const found = await writer.matching(first.definition, { and: pair(relation, from, to) });
    return found.length > 0;
  };
  if (!(await exists(drafts))) return [...drafts];
  const missing: Draft[] = [];
  for (const draft of drafts) if (!(await exists([draft]))) missing.push(draft);
  return missing;
}

/** Links to take away, checked before anything is written. */
export interface Removal {
  readonly request: LinkRequest;
  readonly through: TableDefinition;
  readonly filter: Filter | undefined;
}

export async function removalOf(
  request: LinkRequest,
  definitionOf: DefinitionOf,
  access: Access,
): Promise<Removal> {
  const { relation, remove, path } = request;
  const through = await definitionOf(relation.through, 'delete');
  const column = through.columns.find(({ name }) => name === relation.targetColumn);
  if (column === undefined || !remove.every((id) => fits(column, id))) {
    throw new ValidationError([
      { path: `${path}.remove`, message: `must be ids of ${relation.target}` },
    ]);
  }
  return { request, through, filter: (await access(through, 'delete')).filter };
}

export async function unlink(
  writer: RecordWriter,
  hooks: WriteHooks,
  { request, through, filter }: Removal,
  from: RecordId,
): Promise<void> {
  const table = through.name;
  await hooks.before?.({ table, action: 'delete' });
  const named = pair(request.relation, from, request.remove);
  const removed = await writer.delete(through, {
    and: filter === undefined ? named : [...named, filter],
  });
  await hooks.after?.({ table, action: 'delete', ids: removed });
}
