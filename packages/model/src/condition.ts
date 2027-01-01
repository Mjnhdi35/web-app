import { scalar, z } from '@web-app/validation';
import type { Filter } from './filter.ts';

export const name = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,62}$/, { error: 'invalid name: use a-z, 0-9 and _' });

/** One query takes a limited number of parameters. */
const MAX_IN_VALUES = 1000;

export const condition: z.ZodType<Filter> = z.lazy(() =>
  z.union([
    z.strictObject({ and: z.array(condition).min(1) }),
    z.strictObject({ or: z.array(condition).min(1) }),
    z.strictObject({ not: condition }),
    z.strictObject({ column: name, op: z.literal('is_null'), value: z.boolean() }),
    z.strictObject({
      column: name,
      op: z.literal('in'),
      value: z.array(scalar).min(1).max(MAX_IN_VALUES),
    }),
    z.strictObject({
      column: name,
      op: z.enum(['eq', 'ne', 'gt', 'gte', 'lt', 'lte']),
      value: scalar,
    }),
  ]),
);
