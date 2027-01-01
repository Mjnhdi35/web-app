/** Checks a filter and replaces each relation in it by what the database has to look up. */
import { check, z } from '@web-app/validation';
import { checkValues } from '../model/column-types.ts';
import { condition as leafCondition } from '../model/condition.ts';
import type { TableDefinition } from '../model/definition.ts';
import { MAX_CONDITIONS, tooManyConditions, type Condition } from '../model/filter.ts';
import {
  both,
  columnOf,
  junctionOf,
  MAX_RELATION_DEPTH,
  refuse,
  relationOf,
  type Look,
} from './readable.ts';

const group = z.union([
  z.strictObject({ and: z.array(z.unknown()).min(1) }),
  z.strictObject({ or: z.array(z.unknown()).min(1) }),
  z.strictObject({ not: z.unknown() }),
  z.strictObject({ related: z.string(), where: z.unknown().optional() }),
]);

const textMatch = z.strictObject({
  column: z.string(),
  op: z.enum(['contains', 'starts_with', 'ends_with']),
  value: z.string().min(1),
});

/** A condition on one column. */
function leafOf(table: TableDefinition, input: unknown): Condition {
  const text = check(textMatch, input);
  if (text.ok) {
    const { column, value } = text.value;
    const { type } = columnOf(table, column);
    if (type !== 'string' && type !== 'text') {
      throw refuse(`${column}: only a string or text field can be searched`);
    }
    checkValues({ column, op: 'eq', value }, (name) => columnOf(table, name));
    return text.value;
  }
  const leaf = check(leafCondition, input);
  if (!leaf.ok || !('column' in leaf.value)) throw refuse('the filter is not valid');
  checkValues(leaf.value, (name) => columnOf(table, name));
  return leaf.value;
}

class FilterResolver {
  readonly #look: Look;
  #left = MAX_CONDITIONS;

  constructor(look: Look) {
    this.#look = look;
  }

  async resolve(table: TableDefinition, input: unknown, depth: number): Promise<Condition> {
    this.#left -= 1;
    if (this.#left < 0) throw refuse(tooManyConditions);
    const parsed = check(group, input);
    if (!parsed.ok) return leafOf(table, input);
    const node = parsed.value;
    const inner = (part: unknown) => this.resolve(table, part, depth);
    if ('and' in node) return { and: await Promise.all(node.and.map(inner)) };
    if ('or' in node) return { or: await Promise.all(node.or.map(inner)) };
    if ('not' in node) return { not: await inner(node.not) };
    return this.#related(table, node, depth);
  }

  /** Whether a record of a related table matches, among those the caller may read. */
  async #related(
    table: TableDefinition,
    { related, where: wanted }: { readonly related: string; readonly where?: unknown },
    depth: number,
  ): Promise<Condition> {
    if (depth >= MAX_RELATION_DEPTH) throw refuse('the filter goes too deep into relations');
    const relation = relationOf(table, related);
    const { table: target, filter } = await this.#look(relation.target);
    const asked = wanted === undefined ? undefined : await this.resolve(target, wanted, depth + 1);
    const where = both(asked, filter);
    switch (relation.kind) {
      case 'many_to_one':
        return { exists: { table: target.name, outer: relation.column, inner: 'id', where } };
      case 'one_to_many':
        columnOf(target, relation.targetColumn);
        return { exists: { table: target.name, outer: 'id', inner: relation.targetColumn, where } };
      case 'many_to_many': {
        const through = await junctionOf(relation, this.#look);
        const far: Condition | undefined =
          where === undefined
            ? undefined
            : {
                exists: { table: target.name, outer: relation.targetColumn, inner: 'id', where },
              };
        const link = both(far, through.filter);
        return {
          exists: { table: relation.through, outer: 'id', inner: relation.column, where: link },
        };
      }
    }
  }
}

export const resolveFilter = (
  table: TableDefinition,
  input: unknown,
  look: Look,
): Promise<Condition> => new FilterResolver(look).resolve(table, input, 0);
