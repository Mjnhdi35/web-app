/** The smallest and largest number a field takes. The core checks them, not the database. */
import type { ColumnModel } from './types.ts';

/** `bigint` and `decimal` may arrive as text; past 15 digits the comparison is approximate. */
export function outsideBounds(
  { min, max }: Pick<ColumnModel, 'min' | 'max'>,
  value: unknown,
): string | undefined {
  if (value === null || value === undefined) return undefined;
  const number = Number(value);
  if (min !== undefined && number < min) return `must be at least ${String(min)}`;
  if (max !== undefined && number > max) return `must be at most ${String(max)}`;
  return undefined;
}
