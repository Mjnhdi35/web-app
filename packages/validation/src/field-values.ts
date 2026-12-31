/**
 * What a field of each type may hold. The API, which is the authority, and the forms of the
 * frontends check with the same rules.
 */
import * as z from 'zod';

export const columnTypes = [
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
] as const;
export type ColumnType = (typeof columnTypes)[number];

export const formats = ['email', 'slug'] as const;
export type Format = (typeof formats)[number];

export const widgets = ['text', 'textarea'] as const;
export type Widget = (typeof widgets)[number];

/** Who or when, set by the server on every write (ADR 0021). */
export const autoValues = ['created_at', 'updated_at', 'created_by', 'updated_by'] as const;
export type Auto = (typeof autoValues)[number];

/** The part of a field that decides which values its type has. */
export interface ValueType {
  readonly type: ColumnType;
  readonly length: number | null;
}

/** What a field takes beyond its type. */
export interface ValueRules {
  readonly min?: number | undefined;
  readonly max?: number | undefined;
  readonly format?: Format | undefined;
  /** The only texts the field takes. */
  readonly choices?: readonly string[] | undefined;
}

// PostgreSQL has no year 0000, which ISO 8601 allows.
const hasYear = (text: string) => !text.startsWith('0000');

/** What a value of this field may be, apart from being missing. */
export function valueSchema(field: ValueType): z.ZodType {
  switch (field.type) {
    case 'integer':
      return z.int32();
    case 'bigint':
      return z.int();
    case 'decimal':
    case 'float':
      // Zod refuses infinity and NaN, which JSON cannot carry.
      return z.number();
    case 'date':
      return z.iso.date().refine(hasYear);
    case 'time':
      return z.iso.time();
    case 'uuid':
      return z.uuid();
    case 'string':
      return field.length === null ? z.string() : z.string().max(field.length);
    case 'text':
      return z.string();
    case 'boolean':
      return z.boolean();
    case 'json':
      return z.json();
    case 'datetime':
      return z.iso.datetime({ offset: true }).refine(hasYear);
  }
}

// Building a schema costs far more than one check, and a write checks every value.
const schemas = new WeakMap<ValueType, z.ZodType>();

const MAX_BIGINT = 2n ** 63n;

/** Whether the field could hold the value. A large number may arrive as text, which loses no digit. */
export function fits(field: ValueType, value: unknown): boolean {
  if (typeof value === 'string') {
    if (field.type === 'decimal') return /^-?\d+(\.\d+)?$/.test(value);
    if (field.type === 'bigint') {
      return /^-?\d+$/.test(value) && BigInt(value) >= -MAX_BIGINT && BigInt(value) < MAX_BIGINT;
    }
  }
  let schema = schemas.get(field);
  if (schema === undefined) {
    schema = valueSchema(field);
    schemas.set(field, schema);
  }
  return schema.safeParse(value).success;
}

const formatted: Readonly<Record<Format, z.ZodType>> = {
  email: z.email().max(254),
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
};

/** `bigint` and `decimal` may arrive as text; past 15 digits the comparison is approximate. */
export function outsideBounds(
  { min, max }: Pick<ValueRules, 'min' | 'max'>,
  value: unknown,
): string | undefined {
  if (value === null || value === undefined) return undefined;
  const number = Number(value);
  if (min !== undefined && number < min) return `must be at least ${String(min)}`;
  if (max !== undefined && number > max) return `must be at most ${String(max)}`;
  return undefined;
}

/** Why a value of the right type is refused; the message never repeats it. */
export function ruleProblem(rules: ValueRules, value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (rules.choices !== undefined && !rules.choices.some((choice) => choice === value)) {
    return `must be one of ${rules.choices.join(', ')}`;
  }
  if (rules.format !== undefined && !formatted[rules.format].safeParse(value).success) {
    return `must be ${rules.format === 'email' ? 'an email address' : 'a slug: a-z, 0-9 and -'}`;
  }
  return outsideBounds(rules, value);
}
