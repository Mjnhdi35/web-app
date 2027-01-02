import type { Condition } from '@web-app/model';
import type { Knex } from 'knex';

const operators = { eq: '=', ne: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' } as const;

/** The value as itself inside a LIKE pattern, where %, _ and the backslash mean something. */
const exactly = (value: string) => value.replaceAll(/[\\%_]/g, '\\$&');

/**
 * Adds the condition to a query over the table known as `alias`. Every value goes to the
 * database as a parameter.
 */
export function applyCondition(
  query: Knex.QueryBuilder,
  condition: Condition,
  alias: string,
  depth = 0,
): void {
  const nested = (part: Condition) => (inner: Knex.QueryBuilder) => {
    applyCondition(inner, part, alias, depth);
  };
  if ('not' in condition) {
    void query.whereNot(nested(condition.not));
  } else if ('and' in condition) {
    for (const part of condition.and) void query.where(nested(part));
  } else if ('or' in condition) {
    void query.where((any) => {
      for (const part of condition.or) void any.orWhere(nested(part));
    });
  } else if ('exists' in condition) {
    const { table, outer, inner, where } = condition.exists;
    // Each level needs its own name, because a table may be related to itself.
    const related = `related_${String(depth + 1)}`;
    void query.whereExists((sub) => {
      void sub
        .select(1)
        .from({ [related]: table })
        .whereRaw('?? = ??', [`${related}.${inner}`, `${alias}.${outer}`]);
      if (where !== undefined) {
        void sub.where((filtered) => {
          applyCondition(filtered, where, related, depth + 1);
        });
      }
    });
  } else {
    const column = `${alias}.${condition.column}`;
    if (condition.op === 'is_null') {
      void (condition.value ? query.whereNull(column) : query.whereNotNull(column));
    } else if (condition.op === 'in') {
      void query.whereIn(column, [...condition.value]);
    } else if (condition.op === 'contains') {
      void query.where(column, 'ilike', `%${exactly(condition.value)}%`);
    } else if (condition.op === 'starts_with') {
      void query.where(column, 'ilike', `${exactly(condition.value)}%`);
    } else if (condition.op === 'ends_with') {
      void query.where(column, 'ilike', `%${exactly(condition.value)}`);
    } else {
      void query.where(column, operators[condition.op], condition.value);
    }
  }
}
