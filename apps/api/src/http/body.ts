import { ValidationError } from '@web-app/core';
import type * as z from '@web-app/zod';

/** The request body in the expected envelope; what is inside is checked by the core. */
export function bodyOf<T>(schema: z.ZodType<T>, body: unknown, expected: string): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new ValidationError([], `the body must be ${expected}`);
  return result.data;
}
