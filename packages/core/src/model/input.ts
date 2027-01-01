import { parse as parseOr, type z } from '@web-app/validation';
import { ValidationError } from './errors.ts';

export function parse<T>(schema: z.ZodType<T>, input: unknown, expected: string): T {
  return parseOr(schema, input, () => new ValidationError([], `give ${expected}`));
}
