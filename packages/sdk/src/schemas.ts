/**
 * The answers of the API. Written here and not taken from the core, which a browser
 * build must not pull in; `apps/api/e2e/sdk.test.ts` compares them with the real API.
 */
import { autoValues, columnTypes, formats, meanings, widgets, z } from '@web-app/validation';

export const row = z.record(z.string(), z.unknown());
export type Row = z.infer<typeof row>;

export const page = z.object({
  data: z.array(row),
  total: z.number().optional(),
  next: z.string().nullable().optional(),
});
export type Page = z.infer<typeof page>;

export const rows = z.object({ data: z.array(row) });
/** A number or a UUID, as the table says. */
const recordId = z.union([z.number(), z.string()]);
export type RecordId = z.infer<typeof recordId>;

export const createdIds = z.object({ ids: z.array(recordId) });
export const createdRecord = z.object({ id: recordId });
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
  is_disabled: z.boolean(),
  is_administrator: z.boolean(),
  fields: row.optional(),
});
export type User = z.infer<typeof user>;

const field = z.object({
  name: z.string(),
  type: z.enum(columnTypes),
  length: z.number().nullable(),
  precision: z.number().nullable(),
  scale: z.number().nullable(),
  is_nullable: z.boolean(),
  default: z.unknown(),
  identity: z.boolean(),
  is_unique: z.boolean(),
  is_hidden: z.boolean().optional(),
  is_system: z.boolean().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  format: z.enum(formats).optional(),
  choices: z.array(z.string()).optional(),
  label: z.string().optional(),
  widget: z.enum(widgets).optional(),
  auto: z.enum(autoValues).optional(),
  meaning: z.enum(meanings).optional(),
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
  label: z.string().optional(),
  displayColumn: z.string().optional(),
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
