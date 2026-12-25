/** The changes a developer can ask for, checked once where they enter the core. */
import * as z from 'zod';
import type { Filter } from './filter.ts';
import { columnTypes, valueSchema, type ColumnModel } from './schema.ts';
import { SchemaError } from './errors.ts';

const name = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,62}$/, { error: 'invalid name: use a-z, 0-9 and _' });

const size = {
  length: z.int().min(1).max(10_485_760).optional(),
  precision: z.int().min(1).max(1000).optional(),
  scale: z.int().min(0).max(1000).optional(),
};

const columnSpec = z.strictObject({
  name,
  type: z.enum(columnTypes),
  ...size,
  nullable: z.boolean(),
  default: z.json().optional(),
});

const scalar = z.union([z.string(), z.number(), z.boolean()]);

export const condition: z.ZodType<Filter> = z.lazy(() =>
  z.union([
    z.strictObject({ and: z.array(condition).min(1) }),
    z.strictObject({ or: z.array(condition).min(1) }),
    z.strictObject({ not: condition }),
    z.strictObject({ column: name, op: z.literal('is_null'), value: z.boolean() }),
    z.strictObject({ column: name, op: z.literal('in'), value: z.array(scalar).min(1) }),
    z.strictObject({
      column: name,
      op: z.enum(['eq', 'ne', 'gt', 'gte', 'lt', 'lte']),
      value: scalar,
    }),
  ]),
);

const onDelete = z.enum(['restrict', 'cascade', 'set_null']).default('restrict');

export const schemaChange = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('create_table'),
    table: name,
    description: z.string().optional(),
    columns: z.array(columnSpec),
  }),
  z.strictObject({ kind: z.literal('rename_table'), table: name, to: name }),
  z.strictObject({ kind: z.literal('delete_table'), table: name }),
  z.strictObject({ kind: z.literal('add_column'), table: name, column: columnSpec }),
  z.strictObject({ kind: z.literal('rename_column'), table: name, column: name, to: name }),
  z.strictObject({ kind: z.literal('delete_column'), table: name, column: name }),
  // What is left out stays as it is; `default: null` removes the default.
  z.strictObject({
    kind: z.literal('alter_column'),
    table: name,
    column: name,
    type: z.enum(columnTypes).optional(),
    ...size,
    nullable: z.boolean().optional(),
    default: z.json().optional(),
  }),
  z.strictObject({
    kind: z.literal('add_constraint'),
    table: name,
    constraint: z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('unique'), columns: z.array(name).min(1) }),
      z.strictObject({ kind: z.literal('check'), condition }),
    ]),
  }),
  z.strictObject({ kind: z.literal('drop_constraint'), table: name, constraint: name }),
  z.strictObject({
    kind: z.literal('add_index'),
    table: name,
    columns: z.array(z.strictObject({ name, descending: z.boolean().default(false) })).min(1),
    unique: z.boolean().default(false),
  }),
  z.strictObject({ kind: z.literal('drop_index'), table: name, index: name }),
  // A foreign key on an existing column, with a name in one or both directions.
  z.strictObject({
    kind: z.literal('add_relation'),
    table: name,
    column: name,
    target: name,
    name,
    reverseName: name.optional(),
    onDelete,
  }),
  // Two relations of a junction table, read as one from either end.
  z.strictObject({
    kind: z.literal('add_many_to_many'),
    table: name,
    name,
    through: name,
    column: name,
    targetColumn: name,
    reverseName: name.optional(),
  }),
]);

export type SchemaChange = z.input<typeof schemaChange>;
export type Change = z.output<typeof schemaChange>;
export type ColumnSpec = z.output<typeof columnSpec>;

export function parseChanges(changes: readonly unknown[]): Change[] {
  const result = z.array(schemaChange).min(1).safeParse(changes);
  if (result.success) return result.data;
  throw new SchemaError(
    result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
  );
}

function checked(column: ColumnModel): ColumnModel {
  if (column.default !== null && !valueSchema(column).safeParse(column.default).success) {
    throw new SchemaError(`${column.name}: the default has the wrong type`);
  }
  return column;
}

export function modelOf(spec: ColumnSpec): ColumnModel {
  return checked({
    name: spec.name,
    type: spec.type,
    length: spec.type === 'string' ? (spec.length ?? 255) : null,
    precision: spec.type === 'decimal' ? (spec.precision ?? null) : null,
    scale: spec.type === 'decimal' ? (spec.scale ?? null) : null,
    nullable: spec.nullable,
    default: spec.default ?? null,
    identity: false,
  });
}

export function altered(
  old: ColumnModel,
  change: Extract<Change, { kind: 'alter_column' }>,
): ColumnModel {
  const type = change.type ?? old.type;
  return checked({
    name: old.name,
    type,
    length: type === 'string' ? (change.length ?? old.length ?? 255) : null,
    precision: type === 'decimal' ? (change.precision ?? old.precision) : null,
    scale: type === 'decimal' ? (change.scale ?? old.scale) : null,
    nullable: change.nullable ?? old.nullable,
    default: change.default === undefined ? old.default : change.default,
    identity: old.identity,
  });
}
