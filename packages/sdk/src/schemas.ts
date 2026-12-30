/**
 * The answers of the API. Written here and not taken from the core, which a browser
 * build must not pull in; `apps/api/e2e/sdk.test.ts` compares them with the real API.
 */
import { z } from '@web-app/validation';

export const row = z.record(z.string(), z.unknown());
export type Row = z.infer<typeof row>;

export const page = z.object({ data: z.array(row), total: z.number().optional() });
export type Page = z.infer<typeof page>;

export const rows = z.object({ data: z.array(row) });
export const createdIds = z.object({ ids: z.array(z.number()) });
export const createdId = z.object({ id: z.number() });
export const issued = z.object({ token: z.string(), expiresAt: z.string() });
export type Issued = z.infer<typeof issued>;

export const machineToken = z.object({
  id: z.number(),
  token: z.string(),
  expiresAt: z.string().nullable(),
});
export type MachineToken = z.infer<typeof machineToken>;

export const user = z.object({
  id: z.number(),
  email: z.string(),
  disabled: z.boolean(),
  administrator: z.boolean(),
  fields: row.optional(),
});
export type User = z.infer<typeof user>;

const field = z.object({
  name: z.string(),
  type: z.enum([
    'integer',
    'bigint',
    'decimal',
    'float',
    'string',
    'text',
    'boolean',
    'date',
    'datetime',
    'time',
    'uuid',
    'json',
  ]),
  length: z.number().nullable(),
  precision: z.number().nullable(),
  scale: z.number().nullable(),
  nullable: z.boolean(),
  default: z.unknown(),
  identity: z.boolean(),
  unique: z.boolean(),
  hidden: z.boolean().optional(),
  system: z.boolean().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  format: z.enum(['email', 'slug']).optional(),
  choices: z.array(z.string()).optional(),
  label: z.string().optional(),
  widget: z.enum(['text', 'textarea']).optional(),
  auto: z.enum(['created_at', 'updated_at', 'created_by', 'updated_by']).optional(),
  description: z.string().optional(),
});
export type Field = z.infer<typeof field>;

const relation = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('many_to_one'),
    name: z.string(),
    target: z.string(),
    column: z.string(),
  }),
  z.object({
    kind: z.literal('one_to_many'),
    name: z.string(),
    target: z.string(),
    targetColumn: z.string(),
  }),
  z.object({
    kind: z.literal('many_to_many'),
    name: z.string(),
    target: z.string(),
    through: z.string(),
    column: z.string(),
    targetColumn: z.string(),
  }),
]);
export type Relation = z.infer<typeof relation>;

export const table = z.object({
  name: z.string(),
  description: z.string().optional(),
  columns: z.array(field),
  relations: z.array(relation),
});
export type Table = z.infer<typeof table>;

export const plan = z.object({
  baseVersion: z.number(),
  destructive: z.boolean(),
  steps: z.array(
    z.object({
      change: z.unknown(),
      cost: z.enum(['instant', 'scan', 'rewrite']),
      destructive: z.boolean(),
      lost: z.number(),
    }),
  ),
});
export type Plan = z.infer<typeof plan>;

export const applied = z.object({ version: z.number() });
