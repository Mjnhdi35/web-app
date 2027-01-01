/** Checks records to be created, and the records nested in them, before anything is written. */
import { check, z } from '@web-app/validation';
import {
  type FieldError,
  namesOf,
  problems,
  type RelationModel,
  type Row,
  type TableDefinition,
  ValidationError,
} from '@web-app/model';
import type { Access, Action, Grant } from '@web-app/access';
import { linkable, type Linked, type LinkRequest, linkRequest } from './links.ts';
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
  /** The record at the other end, when this one is a link. */
  readonly linked?: Linked;
}

type DefinitionOf = (table: string, wanted: Action) => Promise<TableDefinition>;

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
export class Drafting {
  readonly found: FieldError[] = [];
  readonly #definitionOf: DefinitionOf;
  readonly #access: Access;
  #left = MAX_RECORDS;

  constructor(definitionOf: DefinitionOf, access: Access) {
    this.#definitionOf = definitionOf;
    this.#access = access;
  }

  #count(): void {
    this.#left -= 1;
    if (this.#left < 0) {
      throw new ValidationError([], `more than ${String(MAX_RECORDS)} records in one write`);
    }
  }

  async draft(
    definition: TableDefinition,
    input: unknown,
    { path, depth, ...parent }: Place,
  ): Promise<Draft | undefined> {
    const grant = await this.#access(definition, 'create');
    this.#count();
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

  /** The records of the junction table that make the links. */
  async links({ relation, add, path }: LinkRequest): Promise<Draft[]> {
    if (add.length === 0) return [];
    const definition = await this.#definitionOf(relation.through, 'create');
    const grant = await this.#access(definition, 'create');
    const other = await linkable(relation, this.#definitionOf, this.#access);
    const parent = { parentColumn: relation.column };
    return add.map((id, index) => {
      this.#count();
      const at = `${path}.add.${String(index)}`;
      const values = { [relation.targetColumn]: id };
      // The id is the only value sent, so it is what a refusal is about; a field of the table
      // that must be filled in names itself.
      const pathOf = (field: string) => (field === relation.targetColumn ? at : `${at}.${field}`);
      this.found.push(...forbidden(definition, grant, values, pathOf));
      this.found.push(...problems(definition, values, pathOf, parent));
      return {
        definition,
        grant,
        values,
        path: at,
        children: [],
        linked: { ...other, id },
        ...parent,
      };
    });
  }

  async #nested(
    relation: RelationModel,
    value: unknown,
    path: string,
    depth: number,
  ): Promise<Draft[]> {
    if (relation.kind === 'many_to_many') {
      const request = linkRequest(relation, value, path);
      if ('message' in request) this.found.push(request);
      else if (request.remove.length > 0) {
        this.found.push({ path: `${path}.remove`, message: 'a new record has no links yet' });
      } else return this.links(request);
      return [];
    }
    if (relation.kind !== 'one_to_many' || !Array.isArray(value) || depth >= MAX_DEPTH) {
      const message = 'only a list of records of a one-to-many relation can be nested';
      this.found.push({ path, message });
      return [];
    }
    const target = await this.#definitionOf(relation.target, 'create');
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
  definitionOf: DefinitionOf,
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
