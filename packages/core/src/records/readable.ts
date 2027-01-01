/** What a caller may see of a table, and the refusals every part of a query shares. */
import { narrowed, type Access } from '../access/access.ts';
import { withoutSecrets } from '../access/secrets.ts';
import type { DefinitionCache } from '../metadata/cache.ts';
import type { ColumnModel, RelationModel, TableDefinition } from '../model/definition.ts';
import { SchemaError, ValidationError } from '../model/errors.ts';
import type { Condition } from '../model/filter.ts';
import { namesOf } from '../model/names.ts';

/** How many relations a filter or an include may follow, one inside the other. */
export const MAX_RELATION_DEPTH = 3;

export interface Readable {
  readonly table: TableDefinition;
  /** What every record returned must match. */
  readonly filter: Condition | undefined;
}

/** Finds a table as the caller of one query may see it. */
export type Look = (name: string) => Promise<Readable>;

export const refuse = (message: string) => new ValidationError([], message);

export const lookFor =
  (definitions: DefinitionCache, access: Access): Look =>
  async (name) => {
    const definition = await definitions.get(name);
    if (definition === undefined) {
      throw new SchemaError(`${name}: no table with that name`, 'not_found');
    }
    const grant = await access(definition, 'read');
    return { table: narrowed(withoutSecrets(definition), grant), filter: grant.filter };
  };

/** Records must meet every condition there is. */
export function both(
  first: Condition | undefined,
  second: Condition | undefined,
): Condition | undefined {
  if (first === undefined) return second;
  return second === undefined ? first : { and: [first, second] };
}

export function columnOf(table: TableDefinition, name: string): ColumnModel {
  const column = namesOf(table).columns.get(name);
  if (column === undefined) throw refuse(`${table.name}: no field ${name}`);
  return column;
}

export function relationOf(table: TableDefinition, name: string): RelationModel {
  const relation = namesOf(table).relations.get(name);
  if (relation === undefined) throw refuse(`${table.name}: no relation ${name}`);
  return relation;
}

/** The junction table of a many-to-many relation, whose two columns must be readable. */
export async function junctionOf(
  relation: Extract<RelationModel, { kind: 'many_to_many' }>,
  look: Look,
): Promise<Readable> {
  const through = await look(relation.through);
  columnOf(through.table, relation.column);
  columnOf(through.table, relation.targetColumn);
  return through;
}
