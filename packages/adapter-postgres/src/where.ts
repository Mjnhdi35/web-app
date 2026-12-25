import type { Filter } from '@web-app/core';
import type { Knex } from 'knex';

const operators = { eq: '=', ne: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' } as const;

/** Adds the filter to a query. Every value goes to the database as a parameter. */
export function applyFilter(query: Knex.QueryBuilder, filter: Filter): void {
  if ('not' in filter) {
    void query.whereNot((inner) => {
      applyFilter(inner, filter.not);
    });
  } else if ('and' in filter) {
    for (const part of filter.and) {
      void query.where((inner) => {
        applyFilter(inner, part);
      });
    }
  } else if ('or' in filter) {
    void query.where((any) => {
      for (const part of filter.or) {
        void any.orWhere((inner) => {
          applyFilter(inner, part);
        });
      }
    });
  } else if (filter.op === 'is_null') {
    void (filter.value ? query.whereNull(filter.column) : query.whereNotNull(filter.column));
  } else if (filter.op === 'in') {
    void query.whereIn(filter.column, [...filter.value]);
  } else {
    void query.where(filter.column, operators[filter.op], filter.value);
  }
}
