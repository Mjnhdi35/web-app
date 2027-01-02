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

export const formats = ['email', 'slug', 'phone', 'url', 'color'] as const;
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
  /** Of a decimal: how many digits in all, and how many of them after the point. */
  readonly precision?: number | null | undefined;
  readonly scale?: number | null | undefined;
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

/** What a text of each format must match, and how a refusal says it. */
export const formatRules: Readonly<
  Record<Format, { readonly schema: z.ZodType; readonly says: string }>
> = {
  email: { schema: z.email().max(254), says: 'an email address' },
  slug: {
    schema: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
    says: 'a slug: a-z, 0-9 and -',
  },
  phone: {
    schema: z.string().regex(/^\+?[0-9 ()-]{5,32}$/),
    says: 'a phone number: digits, spaces, (), - and a leading +',
  },
  // Only these two, so a stored link can never run a script.
  url: { schema: z.url({ protocol: /^https?$/ }), says: 'a link that starts with http or https' },
  color: { schema: z.string().regex(/^#[0-9a-f]{6}$/), says: 'a colour such as #1a2b3c' },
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

/** The database would round what does not fit after the point, and say nothing. */
function digitsProblem({ precision, scale }: ValueRules, value: unknown): string | undefined {
  if (typeof precision !== 'number') return undefined;
  const text =
    typeof value === 'number'
      ? // Without an exponent, and with as many digits as the number has.
        value.toLocaleString('en', { useGrouping: false, maximumSignificantDigits: 17 })
      : String(value);
  const [whole = '', part = ''] = text.replace('-', '').split('.');
  const after = scale ?? 0;
  // Not by cutting the zeros at the end: that takes minutes for a long text of zeros.
  if (/[^0]/.test(part.slice(after))) {
    return after === 0
      ? 'must be a whole number'
      : `must have at most ${String(after)} digits after the point`;
  }
  const before = precision - after;
  return whole.replace(/^0+/, '').length > before
    ? `must have at most ${String(before)} digits before the point`
    : undefined;
}

/** Why a value of the right type is refused; the message never repeats it. */
export function ruleProblem(rules: ValueRules, value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (rules.choices !== undefined && !rules.choices.some((choice) => choice === value)) {
    return `must be one of ${rules.choices.join(', ')}`;
  }
  if (rules.format !== undefined && !formatRules[rules.format].schema.safeParse(value).success) {
    return `must be ${formatRules[rules.format].says}`;
  }
  return digitsProblem(rules, value) ?? outsideBounds(rules, value);
}
