/** The changes a developer can ask for, checked once where they enter the core. */
import {
  describeProblems,
  fits,
  outsideBounds,
  parse,
  ruleProblem,
  scalar,
  z,
} from '@web-app/validation';
import type { Filter } from '../records/filter.ts';
import {
  autoValues,
  columnTypes,
  formats,
  idTypes,
  widgets,
  type Auto,
  type ColumnModel,
} from '../schema/types.ts';
import { SchemaError } from '../errors.ts';

const name = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,62}$/, { error: 'invalid name: use a-z, 0-9 and _' });

// Every PostgreSQL table has these columns already.
const systemColumns = new Set(['tableoid', 'xmin', 'cmin', 'xmax', 'cmax', 'ctid']);
const columnName = name.refine((value) => !systemColumns.has(value), {
  error: 'the name is reserved by the database',
});

/** One query takes a limited number of parameters. */
const MAX_IN_VALUES = 1000;

const size = {
  length: z.int().min(1).max(10_485_760).optional(),
  precision: z.int().min(1).max(1000).optional(),
  scale: z.int().min(0).max(1000).optional(),
};

const description = z.string().max(1000);
const NUMBERS = new Set(['integer', 'bigint', 'decimal', 'float']);

const MAX_CHOICES = 100;
const format = z.enum(formats);
const choices = z
  .array(z.string().min(1).max(255))
  .min(1)
  .max(MAX_CHOICES)
  .refine((values) => new Set(values).size === values.length, { error: 'choices repeat' });
const label = z.string().min(1).max(100);
const widget = z.enum(widgets);

const columnSpec = z.strictObject({
  name: columnName,
  description: description.optional(),
  is_unique: z.boolean().optional(),
  type: z.enum(columnTypes),
  ...size,
  is_nullable: z.boolean(),
  default: z.json().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  format: format.optional(),
  choices: choices.optional(),
  label: label.optional(),
  widget: widget.optional(),
  auto: z.enum(autoValues).optional(),
});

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

const onDelete = z.enum(['restrict', 'cascade', 'set_null']).default('restrict');

const requestedChange = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('create_table'),
    table: name,
    description: description.optional(),
    idType: z.enum(idTypes).default('integer'),
    columns: z.array(columnSpec),
  }),
  z.strictObject({ kind: z.literal('rename_table'), table: name, to: name }),
  z.strictObject({ kind: z.literal('delete_table'), table: name }),
  z.strictObject({ kind: z.literal('add_column'), table: name, column: columnSpec }),
  z.strictObject({ kind: z.literal('rename_column'), table: name, column: name, to: columnName }),
  z.strictObject({ kind: z.literal('delete_column'), table: name, column: name }),
  // What is left out stays as it is; `default: null` removes the default.
  z.strictObject({
    kind: z.literal('alter_column'),
    table: name,
    column: name,
    type: z.enum(columnTypes).optional(),
    ...size,
    is_nullable: z.boolean().optional(),
    default: z.json().optional(),
    // `null` removes the bound.
    min: z.number().nullable().optional(),
    max: z.number().nullable().optional(),
    format: format.nullable().optional(),
    choices: choices.nullable().optional(),
    label: label.nullable().optional(),
    widget: widget.nullable().optional(),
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
    is_unique: z.boolean().default(false),
  }),
  z.strictObject({ kind: z.literal('drop_index'), table: name, index: name }),
  // What people read about a table or one column; null removes it, left out keeps it.
  z.strictObject({
    kind: z.literal('describe'),
    table: name,
    column: name.optional(),
    description: description.nullable().optional(),
    // Of a table only; the label of a column is set by `alter_column`.
    label: label.nullable().optional(),
    displayColumn: name.nullable().optional(),
    // The columns a developer added to sys_tables, or to sys_fields when a column is named.
    values: z
      .record(z.string(), z.json())
      .refine((values) => Object.keys(values).length > 0, { error: 'no value' })
      .optional(),
  }),
  // A new column and its relation, as one request.
  z.strictObject({
    kind: z.literal('add_reference'),
    table: name,
    // The column is `<name>_id`, so three characters are kept free.
    name: name.max(60),
    target: name,
    reverseName: name.optional(),
    is_nullable: z.boolean(),
    onDelete,
  }),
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

/** What was asked for. A reference takes the type of its column from the target. */
export type Requested = z.output<typeof requestedChange>;
export type SchemaChange = z.input<typeof requestedChange>;
/** What the planner and the steps work on: the shorthands are written out. */
export type Change = Exclude<Requested, { kind: 'add_reference' }>;
export type ColumnSpec = z.output<typeof columnSpec>;

const uniqueOn = (table: string, column: string): Change => ({
  kind: 'add_constraint',
  table,
  constraint: { kind: 'unique', columns: [column] },
});

/** A reference written out: a column of the type the target is identified by, and its relation. */
export function referenceSteps(
  change: Extract<Requested, { kind: 'add_reference' }>,
  type: ColumnModel['type'],
): Change[] {
  const { table, target, reverseName, is_nullable, onDelete } = change;
  const column = `${change.name}_id`;
  return [
    { kind: 'add_column', table, column: { name: column, type, is_nullable } },
    { kind: 'add_relation', table, column, target, name: change.name, reverseName, onDelete },
  ];
}

function expand(change: Requested): Requested[] {
  switch (change.kind) {
    case 'create_table': {
      const columns = change.columns.map((c) => ({ ...c, is_unique: undefined }));
      const unique = change.columns.filter((c) => c.is_unique === true);
      return [{ ...change, columns }, ...unique.map((c) => uniqueOn(change.table, c.name))];
    }
    case 'add_column': {
      const added = { ...change, column: { ...change.column, is_unique: undefined } };
      const { name: column, is_unique } = change.column;
      return is_unique === true ? [added, uniqueOn(change.table, column)] : [added];
    }
    case 'add_index': {
      if (!change.is_unique) return [change];
      if (change.columns.some((c) => c.descending)) {
        throw new SchemaError(`${change.table}: a unique rule has no direction`);
      }
      const columns = change.columns.map((c) => c.name);
      return [
        { kind: 'add_constraint', table: change.table, constraint: { kind: 'unique', columns } },
      ];
    }
    case 'rename_table':
    case 'delete_table':
    case 'rename_column':
    case 'delete_column':
    case 'alter_column':
    case 'add_constraint':
    case 'drop_constraint':
    case 'drop_index':
    case 'add_relation':
    case 'add_reference':
    case 'add_many_to_many':
      return [change];
    case 'describe': {
      const { table, column, label, displayColumn, values } = change;
      const ofTable = label !== undefined || displayColumn !== undefined;
      if (column !== undefined && ofTable) {
        throw new SchemaError(`${table}: label and displayColumn are of a table, not a column`);
      }
      if (change.description === undefined && !ofTable && values === undefined) {
        throw new SchemaError(`${table}: give a description, a label, a displayColumn or values`);
      }
      return [change];
    }
  }
}

export function parseChanges(changes: readonly unknown[]): Requested[] {
  return parse(
    z.array(requestedChange).min(1),
    changes,
    (problems) => new SchemaError(describeProblems(problems)),
  ).flatMap(expand);
}

function checked(column: ColumnModel): ColumnModel {
  if (column.default !== null && !fits(column, column.default)) {
    throw new SchemaError(`${column.name}: the default has the wrong type`);
  }
  checkBounds(column);
  checkContent(column);
  return column;
}

const autoTypes: Readonly<Record<Auto, ColumnModel['type']>> = {
  created_at: 'datetime',
  updated_at: 'datetime',
  created_by: 'integer',
  updated_by: 'integer',
};

/** Only text names a record to a person, and a hidden value is never shown. */
export const namesRecords = (column: ColumnModel): boolean =>
  (column.type === 'string' || column.type === 'text') && column.is_hidden !== true;

/** The settings of ADR 0021. */
function checkContent(column: ColumnModel): void {
  const { name, type, length, auto } = column;
  const refuse = (message: string) => new SchemaError(`${name}: ${message}`);
  if ((column.format !== undefined || column.choices !== undefined) && type !== 'string') {
    throw refuse('format and choices are for string fields');
  }
  if (column.format !== undefined && column.choices !== undefined) {
    throw refuse('give a format or choices, not both');
  }
  if (length !== null && column.choices?.some((choice) => choice.length > length) === true) {
    throw refuse('a choice is longer than the field');
  }
  if (column.widget !== undefined) {
    if (!['string', 'text'].includes(type) || column.choices !== undefined) {
      throw refuse('a widget is for text without choices');
    }
  }
  if (auto !== undefined) {
    if (type !== autoTypes[auto]) throw refuse(`${auto} needs the type ${autoTypes[auto]}`);
    if (!column.is_nullable || column.default !== null) {
      throw refuse(`${auto} must be nullable and have no default`);
    }
  }
  if (column.default !== null && ruleProblem(column, column.default) !== undefined) {
    throw refuse('the default is refused by the rules of the field');
  }
}

function checkBounds(column: ColumnModel): void {
  const { name, type, min, max } = column;
  const bounds = [min, max].filter((bound) => bound !== undefined);
  if (bounds.length === 0) return;
  if (!NUMBERS.has(type)) throw new SchemaError(`${name}: min and max are for numbers`);
  if (type !== 'decimal' && type !== 'float' && !bounds.every((bound) => Number.isInteger(bound))) {
    throw new SchemaError(`${name}: min and max of a whole number must be whole`);
  }
  if (min !== undefined && max !== undefined && min > max) {
    throw new SchemaError(`${name}: min is above max`);
  }
  if (outsideBounds(column, column.default) !== undefined) {
    throw new SchemaError(`${name}: the default is outside min and max`);
  }
}

const settings = ['min', 'max', 'format', 'choices', 'label', 'widget'] as const;
type Settings = Pick<ColumnModel, (typeof settings)[number]>;

/** Left out keeps the old setting, null removes it. */
function merged(
  old: Settings,
  wanted: { [K in keyof Settings]?: Settings[K] | null | undefined },
): Settings {
  const entries = settings.flatMap((key) => {
    const value = wanted[key] === undefined ? old[key] : wanted[key];
    return value === undefined || value === null ? [] : [[key, value]];
  });
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- keys and values come from `Settings`
  return Object.fromEntries(entries) as Settings;
}

export function modelOf(spec: ColumnSpec): ColumnModel {
  return checked({
    name: spec.name,
    type: spec.type,
    length: spec.type === 'string' ? (spec.length ?? 255) : null,
    precision: spec.type === 'decimal' ? (spec.precision ?? null) : null,
    scale: spec.type === 'decimal' ? (spec.scale ?? null) : null,
    is_nullable: spec.is_nullable,
    default: spec.default ?? null,
    identity: false,
    ...merged({}, spec),
    ...(spec.auto === undefined ? {} : { auto: spec.auto }),
    ...(spec.description === undefined ? {} : { description: spec.description }),
  });
}

export function altered(
  old: ColumnModel,
  change: Extract<Change, { kind: 'alter_column' }>,
): ColumnModel {
  const type = change.type ?? old.type;
  const { min, max, format: f, choices: c, label: l, widget: w, ...rest } = old;
  const kept = merged({}, { min, max, format: f, choices: c, label: l, widget: w });
  return checked({
    ...rest,
    ...merged(kept, change),
    name: old.name,
    type,
    length: type === 'string' ? (change.length ?? old.length ?? 255) : null,
    precision: type === 'decimal' ? (change.precision ?? old.precision) : null,
    scale: type === 'decimal' ? (change.scale ?? old.scale) : null,
    is_nullable: change.is_nullable ?? old.is_nullable,
    default: change.default === undefined ? old.default : change.default,
    identity: old.identity,
  });
}
