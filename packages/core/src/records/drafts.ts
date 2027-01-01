/** Checks records to be created, and the records nested in them, before anything is written. */
import { check, z } from '@web-app/validation';
import type { Access, Grant } from '../access/access.ts';
import type { RelationModel, Row, TableDefinition } from '../model/definition.ts';
import { ValidationError, type FieldError } from '../model/errors.ts';
import { namesOf } from '../model/names.ts';
import { problems } from '../model/record-problems.ts';
import { MAX_RECORDS } from './targets.ts';

const MAX_DEPTH = 3;
const object = z.record(z.string(), z.unknown());

export interface Draft {
  readonly definition: TableDefinition;
  /** What the caller may do with this table. */
  readonly grant: Grant;
  readonly values: Row;
  readonly path: string;
  /** The column that receives the id of the record this one was nested in. */
  readonly parentColumn?: string;
  readonly children: readonly Draft[];
}

interface Place {
  readonly path: string;
  readonly depth: number;
  readonly parentColumn?: string;
}

/** Fields the caller may not write are answered like fields that do not exist. */
export function forbidden(
  definition: TableDefinition,
  { fields }: Grant,
  values: Row,
  path: (field: string) => string,
): FieldError[] {
  if (fields === undefined) return [];
  return definition.columns
    .filter((c) => Object.hasOwn(values, c.name) && c.name !== 'id' && !fields.has(c.name))
    .map((c) => ({ path: path(c.name), message: 'no such field' }));
}

/** Collects every problem of one write, so the caller learns of all of them at once. */
class Drafting {
  readonly found: FieldError[] = [];
  readonly #definitionOf: (table: string) => Promise<TableDefinition>;
  readonly #access: Access;
  #left = MAX_RECORDS;

  constructor(definitionOf: (table: string) => Promise<TableDefinition>, access: Access) {
    this.#definitionOf = definitionOf;
    this.#access = access;
  }

  async draft(
    definition: TableDefinition,
    input: unknown,
    { path, depth, ...parent }: Place,
  ): Promise<Draft | undefined> {
    const grant = await this.#access(definition, 'create');
    this.#left -= 1;
    if (this.#left < 0) {
      throw new ValidationError([], `more than ${String(MAX_RECORDS)} records in one write`);
    }
    const parsed = check(object, input);
    if (!parsed.ok) {
      this.found.push({ path, message: 'must be a record' });
      return undefined;
    }
    const values: Record<string, unknown> = {};
    const children: Draft[] = [];
    for (const [field, value] of Object.entries(parsed.value)) {
      const relation = namesOf(definition).relations.get(field);
      if (relation === undefined) values[field] = value;
      else children.push(...(await this.#nested(relation, value, `${path}.${field}`, depth)));
    }
    const pathOf = (field: string) => `${path}.${field}`;
    this.found.push(...forbidden(definition, grant, values, pathOf));
    this.found.push(...problems(definition, values, pathOf, parent));
    return { definition, grant, values, path, children, ...parent };
  }

  async #nested(
    relation: RelationModel,
    value: unknown,
    path: string,
    depth: number,
  ): Promise<Draft[]> {
    if (relation.kind !== 'one_to_many' || !Array.isArray(value) || depth >= MAX_DEPTH) {
      const message = 'only a list of records of a one-to-many relation can be nested';
      this.found.push({ path, message });
      return [];
    }
    const target = await this.#definitionOf(relation.target);
    const parentColumn = relation.targetColumn;
    const children: Draft[] = [];
    for (const [index, item] of value.entries()) {
      const place = { path: `${path}.${String(index)}`, depth: depth + 1, parentColumn };
      const child = await this.draft(target, item, place);
      if (child !== undefined) children.push(child);
    }
    return children;
  }
}

export async function draftRecords(
  definition: TableDefinition,
  records: readonly unknown[],
  definitionOf: (table: string) => Promise<TableDefinition>,
  access: Access,
): Promise<Draft[]> {
  if (records.length === 0 || records.length > MAX_RECORDS) {
    throw new ValidationError([], `give 1 to ${String(MAX_RECORDS)} records`);
  }
  const drafting = new Drafting(definitionOf, access);
  const drafts: Draft[] = [];
  for (const [index, input] of records.entries()) {
    const draft = await drafting.draft(definition, input, { path: String(index), depth: 1 });
    if (draft !== undefined) drafts.push(draft);
  }
  if (drafting.found.length > 0) throw new ValidationError(drafting.found);
  return drafts;
}
