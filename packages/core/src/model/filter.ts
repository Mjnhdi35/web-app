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

/** A condition on one column. */
export type Comparison = Extract<Filter, { readonly column: string }>;

/** What each kind of node becomes, given what its parts became. */
interface Cases<R> {
  readonly and: (parts: readonly R[]) => R;
  readonly or: (parts: readonly R[]) => R;
  readonly not: (part: R) => R;
  readonly comparison: (comparison: Comparison) => R;
}

/** The one walk over a filter, from the comparisons up. */
function fold<R>(filter: Filter, cases: Cases<R>): R {
  const inner = (part: Filter) => fold(part, cases);
  if ('not' in filter) return cases.not(inner(filter.not));
  if ('and' in filter) return cases.and(filter.and.map(inner));
  if ('or' in filter) return cases.or(filter.or.map(inner));
  return cases.comparison(filter);
}

export function countConditions(filter: Filter): number {
  const group = (parts: readonly number[]) => parts.reduce((total, part) => total + part, 1);
  return fold(filter, { and: group, or: group, not: (part) => part + 1, comparison: () => 1 });
}

export function filterColumns(filter: Filter): string[] {
  const group = (parts: readonly string[][]) => [...new Set(parts.flat())];
  return fold<string[]>(filter, {
    and: group,
    or: group,
    not: (part) => part,
    comparison: ({ column }) => [column],
  });
}

export function renameColumns(filter: Filter, name: (column: string) => string): Filter {
  return fold<Filter>(filter, {
    and: (and) => ({ and }),
    or: (or) => ({ or }),
    not: (not) => ({ not }),
    comparison: (comparison) => ({ ...comparison, column: name(comparison.column) }),
  });
}

/** The reverse of `storedFilter`. */
export function toStored(filter: Filter, columnId: (name: string) => number): unknown {
  return fold<unknown>(filter, {
    and: (and) => ({ and }),
    or: (or) => ({ or }),
    not: (not) => ({ not }),
    comparison: ({ column, ...rest }) => ({ column_id: columnId(column), ...rest }),
  });
}

/** The ids of the columns a stored filter compares. */
export function storedColumnIds(stored: unknown): unknown[] {
  if (typeof stored !== 'object' || stored === null) return [];
  const entries: [string, unknown][] = Object.entries(stored);
  return entries.flatMap(([key, value]) =>
    key === 'column_id' ? [value] : storedColumnIds(value),
  );
}

function holds(comparison: Comparison, value: unknown): boolean | null {
  if (comparison.op === 'is_null') return (value === null) === comparison.value;
  if (value === null) return null;
  if (comparison.op === 'in') return comparison.value.some((candidate) => candidate === value);
  if (comparison.op === 'eq') return value === comparison.value;
  if (comparison.op === 'ne') return value !== comparison.value;
  if (typeof value !== 'number' && typeof value !== 'string') return false;
  const order = value < comparison.value ? -1 : value > comparison.value ? 1 : 0;
  switch (comparison.op) {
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

/** As in SQL, a comparison with a missing value is unknown (null), not false. */
export function matches(filter: Filter, record: Readonly<Record<string, unknown>>): boolean | null {
  /** One part that is `decisive` settles the group; failing that, an unknown one leaves it open. */
  const group = (decisive: boolean) => (parts: readonly (boolean | null)[]) => {
    if (parts.includes(decisive)) return decisive;
    return parts.includes(null) ? null : !decisive;
  };
  return fold<boolean | null>(filter, {
    and: group(false),
    or: group(true),
    not: (part) => (part === null ? null : !part),
    comparison: (comparison) => holds(comparison, record[comparison.column] ?? null),
  });
}

export const equals = (column: string, value: number | string): Filter => ({
  column,
  op: 'eq',
  value,
});
