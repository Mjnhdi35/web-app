import type { Filter, Scalar } from '@web-app/core';
import type { Knex } from 'knex';

const operators = { eq: '=', ne: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' } as const;

/**
 * A condition as SQL text with its values written in, because DDL takes no parameters.
 * Knex does the quoting.
 */
export function conditionSql(db: Knex, filter: Filter): string {
  const literal = (sql: string, bindings: (Scalar | string)[]) => db.raw(sql, bindings).toQuery();
  if ('not' in filter) return `not (${conditionSql(db, filter.not)})`;
  if ('and' in filter) return `(${filter.and.map((part) => conditionSql(db, part)).join(' and ')})`;
  if ('or' in filter) return `(${filter.or.map((part) => conditionSql(db, part)).join(' or ')})`;
  if (filter.op === 'is_null') {
    return literal(filter.value ? '?? is null' : '?? is not null', [filter.column]);
  }
  if (filter.op === 'in') {
    const places = filter.value.map(() => '?').join(', ');
    return literal(`?? in (${places})`, [filter.column, ...filter.value]);
  }
  return literal(`?? ${operators[filter.op]} ?`, [filter.column, filter.value]);
}
