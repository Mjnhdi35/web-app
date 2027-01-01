import { scalar, z } from '@web-app/validation';

export type Scalar = string | number | boolean;

/** A condition on one record, without any database syntax (ADR 0008). */
export type Filter =
  | { readonly and: readonly Filter[] }
  | { readonly or: readonly Filter[] }
  | { readonly not: Filter }
  | { readonly column: string; readonly op: 'is_null'; readonly value: boolean }
  | { readonly column: string; readonly op: 'in'; readonly value: readonly Scalar[] }
  | {
      readonly column: string;
      readonly op: 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte';
      readonly value: Scalar;
    };

/**
 * Text that holds, starts with or ends with a value, ignoring case. Only a query takes it:
 * stored filters and writes have no use for it.
 */
export interface TextMatch {
  readonly column: string;
  readonly op: 'contains' | 'starts_with' | 'ends_with';
  readonly value: string;
}

/** A filter that may also match text or ask whether a related record exists. */
export type Condition =
  | Filter
  | TextMatch
  | { readonly and: readonly Condition[] }
  | { readonly or: readonly Condition[] }
  | { readonly not: Condition }
  | {
      readonly exists: {
        readonly table: string;
        /** A column of the outer record, and the column of the related one that equals it. */
        readonly outer: string;
        readonly inner: string;
        readonly where?: Condition | undefined;
      };
    };

/** The stored form names a column by id, so renaming the column does not change it. */
export function storedFilter(columnName: (id: number) => string): z.ZodType<Filter> {
  const column = z.int().transform(columnName);
  const filter: z.ZodType<Filter> = z.lazy(() =>
    z.union([
      z.strictObject({ and: z.array(filter).min(1) }),
      z.strictObject({ or: z.array(filter).min(1) }),
      z.strictObject({ not: filter }),
      z
        .strictObject({ column_id: column, op: z.literal('is_null'), value: z.boolean() })
        .transform(({ column_id, ...rest }) => ({ column: column_id, ...rest })),
      z
        .strictObject({ column_id: column, op: z.literal('in'), value: z.array(scalar).min(1) })
        .transform(({ column_id, ...rest }) => ({ column: column_id, ...rest })),
      z
        .strictObject({
          column_id: column,
          op: z.enum(['eq', 'ne', 'gt', 'gte', 'lt', 'lte']),
          value: scalar,
        })
        .transform(({ column_id, ...rest }) => ({ column: column_id, ...rest })),
    ]),
  );
  return filter;
}

/** Requirement N2: how many conditions one filter may hold, `and`, `or` and `not` included. */
export const MAX_CONDITIONS = 50;

export const tooManyConditions = `a filter may hold ${String(MAX_CONDITIONS)} conditions at most`;

export function countConditions(filter: Filter): number {
  if ('not' in filter) return 1 + countConditions(filter.not);
  const parts = 'and' in filter ? filter.and : 'or' in filter ? filter.or : [];
  return parts.reduce((total, part) => total + countConditions(part), 1);
}

export function filterColumns(filter: Filter): string[] {
  if ('not' in filter) return filterColumns(filter.not);
  if ('and' in filter) return [...new Set(filter.and.flatMap(filterColumns))];
  if ('or' in filter) return [...new Set(filter.or.flatMap(filterColumns))];
  return [filter.column];
}

export function renameColumns(filter: Filter, name: (column: string) => string): Filter {
  if ('not' in filter) return { not: renameColumns(filter.not, name) };
  if ('and' in filter) return { and: filter.and.map((part) => renameColumns(part, name)) };
  if ('or' in filter) return { or: filter.or.map((part) => renameColumns(part, name)) };
  return { ...filter, column: name(filter.column) };
}

/** The reverse of `storedFilter`. */
export function toStored(filter: Filter, columnId: (name: string) => number): unknown {
  if ('not' in filter) return { not: toStored(filter.not, columnId) };
  if ('and' in filter) return { and: filter.and.map((part) => toStored(part, columnId)) };
  if ('or' in filter) return { or: filter.or.map((part) => toStored(part, columnId)) };
  const { column, ...rest } = filter;
  return { column_id: columnId(column), ...rest };
}

/** The ids of the columns a stored filter compares. */
export function storedColumnIds(stored: unknown): unknown[] {
  if (typeof stored !== 'object' || stored === null) return [];
  const entries: [string, unknown][] = Object.entries(stored);
  return entries.flatMap(([key, value]) =>
    key === 'column_id' ? [value] : storedColumnIds(value),
  );
}

/** As in SQL, a comparison with a missing value is unknown (null), not false. */
export function matches(filter: Filter, record: Readonly<Record<string, unknown>>): boolean | null {
  if ('not' in filter) {
    const result = matches(filter.not, record);
    return result === null ? null : !result;
  }
  if ('and' in filter || 'or' in filter) {
    const all = 'and' in filter;
    const results = ('and' in filter ? filter.and : filter.or).map((part) => matches(part, record));
    if (results.includes(!all)) return !all;
    return results.includes(null) ? null : all;
  }
  const value = record[filter.column] ?? null;
  if (filter.op === 'is_null') return (value === null) === filter.value;
  if (value === null) return null;
  if (filter.op === 'in') return filter.value.some((candidate) => candidate === value);
  if (filter.op === 'eq') return value === filter.value;
  if (filter.op === 'ne') return value !== filter.value;
  if (typeof value !== 'number' && typeof value !== 'string') return false;
  const order = value < filter.value ? -1 : value > filter.value ? 1 : 0;
  switch (filter.op) {
    case 'gt':
      return order > 0;
    case 'gte':
      return order >= 0;
    case 'lt':
      return order < 0;
    case 'lte':
      return order <= 0;
  }
}

export const equals = (column: string, value: number | string): Filter => ({
  column,
  op: 'eq',
  value,
});
