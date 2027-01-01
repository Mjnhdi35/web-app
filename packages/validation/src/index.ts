/** The one way the repository uses zod: schemas are built with `z`, values checked here. */
import * as z from 'zod';

export { z };
export * from './column-meanings.ts';
export * from './field-values.ts';
export * from './records.ts';
export * from './suggest-name.ts';

export interface Problem {
  /** For example `items.1.quantity`; empty for the value itself. */
  readonly path: string;
  readonly message: string;
}

export type Checked<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly problems: readonly Problem[] };

export function check<T>(schema: z.ZodType<T>, input: unknown): Checked<T> {
  const result = schema.safeParse(input);
  if (result.success) return { ok: true, value: result.data };
  const problems = result.error.issues.map(({ path, message }) => ({
    path: path.map(String).join('.'),
    message,
  }));
  return { ok: false, problems };
}

/** The value, or the error the caller makes from the problems. */
export function parse<T>(
  schema: z.ZodType<T>,
  input: unknown,
  refuse: (problems: readonly Problem[]) => Error,
): T {
  const result = check(schema, input);
  if (result.ok) return result.value;
  throw refuse(result.problems);
}

/** `path: message`, joined with `; `. `at` is put before every path. */
export function describeProblems(problems: readonly Problem[], at?: string): string {
  return problems
    .map(({ path, message }) => {
      const where = at === undefined ? path : path === '' ? at : `${at}.${path}`;
      return `${where}: ${message}`;
    })
    .join('; ');
}

/** An integer written as digits, as environment variables are. */
export function integerText(range: {
  readonly min: number;
  readonly max: number;
  readonly fallback: number;
}): z.ZodType<number> {
  return z
    .string()
    .regex(/^\d+$/)
    .default(String(range.fallback))
    .transform(Number)
    .pipe(z.int().min(range.min).max(range.max));
}

export const scalar: z.ZodType<string | number | boolean> = z.union([
  z.string(),
  z.number(),
  z.boolean(),
]);
