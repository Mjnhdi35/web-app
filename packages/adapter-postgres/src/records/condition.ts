import type { Filter, Scalar } from '@web-app/model';
import type { Knex } from 'knex';

const operators = { eq: '=', ne: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' } as const;

/**
 * A value as SQL text. Knex reads a "?" in finished SQL as a parameter and drops the
 * backslashes before it, so text holding one is written with that character as an escape.
 */
export function literal(db: Knex, value: Scalar): string {
  if (typeof value !== 'string' || !value.includes('?')) return db.raw('?', [value]).toQuery();
  const escaped = value.replaceAll('\\', '\\\\').replaceAll("'", "''").replaceAll('?', '\\x3F');
  return `E'${escaped}'`;
}

/** A condition as SQL text with its values written in, because DDL takes no parameters. */
export function conditionSql(db: Knex, filter: Filter): string {
  if ('not' in filter) return `not (${conditionSql(db, filter.not)})`;
  if ('and' in filter) return `(${filter.and.map((part) => conditionSql(db, part)).join(' and ')})`;
  if ('or' in filter) return `(${filter.or.map((part) => conditionSql(db, part)).join(' or ')})`;
  const column = db.raw('??', [filter.column]).toQuery();
  if (filter.op === 'is_null') return `${column} is ${filter.value ? '' : 'not '}null`;
  if (filter.op === 'in') {
    return `${column} in (${filter.value.map((value) => literal(db, value)).join(', ')})`;
  }
  return `${column} ${operators[filter.op]} ${literal(db, filter.value)}`;
}
