/** What a field takes beyond its type. The core checks it, not the database. */
import { check, z } from '@web-app/validation';
import type { ColumnModel, Format } from './types.ts';

const formatted: Readonly<Record<Format, z.ZodType>> = {
  email: z.email().max(254),
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
};

/** Why a value of the right type is refused; the message never repeats it. */
export function ruleProblem(
  column: Pick<ColumnModel, 'min' | 'max' | 'format' | 'choices'>,
  value: unknown,
): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (column.choices !== undefined && !column.choices.some((choice) => choice === value)) {
    return `must be one of ${column.choices.join(', ')}`;
  }
  if (column.format !== undefined && !check(formatted[column.format], value).ok) {
    return `must be ${column.format === 'email' ? 'an email address' : 'a slug: a-z, 0-9 and -'}`;
  }
  return outsideBounds(column, value);
}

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
