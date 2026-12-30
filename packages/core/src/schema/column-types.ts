import { check } from '@web-app/validation';
import { SchemaError } from '../errors.ts';
import type { Filter } from '../records/filter.ts';
import { valueSchema, type ColumnModel } from './types.ts';

export function sameType(a: ColumnModel, b: ColumnModel): boolean {
  return (
    a.type === b.type && a.length === b.length && a.precision === b.precision && a.scale === b.scale
  );
}

/** Whether every stored value can stay as it is, so the database need not rewrite the table. */
export function keepsStorage(from: ColumnModel, to: ColumnModel): boolean {
  if (sameType(from, to)) return true;
  if (from.type === 'string' && to.type === 'text') return true;
  if (from.type === 'string' && to.type === 'string') {
    return from.length !== null && to.length !== null && to.length >= from.length;
  }
  if (from.type === 'decimal' && to.type === 'decimal') {
    return (
      to.precision === null ||
      (from.precision !== null && to.precision >= from.precision && to.scale === from.scale)
    );
  }
  return false;
}

const MAX_BIGINT = 2n ** 63n;

// Building a schema costs far more than one check, and a write checks every value.
const schemas = new WeakMap<ColumnModel, ReturnType<typeof valueSchema>>();

function schemaOf(column: ColumnModel): ReturnType<typeof valueSchema> {
  let schema = schemas.get(column);
  if (schema === undefined) {
    schema = valueSchema(column);
    schemas.set(column, schema);
  }
  return schema;
}

/** Whether the column could hold the value. A large number may arrive as text, which loses no digit. */
export function fits(column: ColumnModel, value: unknown): boolean {
  if (typeof value === 'string') {
    if (column.type === 'decimal') return /^-?\d+(\.\d+)?$/.test(value);
    if (column.type === 'bigint') {
      return /^-?\d+$/.test(value) && BigInt(value) >= -MAX_BIGINT && BigInt(value) < MAX_BIGINT;
    }
  }
  return check(schemaOf(column), value).ok;
}

/** The database reads the text compared with a `json` column as JSON. */
function comparable(column: ColumnModel, value: unknown): boolean {
  if (!fits(column, value)) return false;
  if (column.type !== 'json' || typeof value !== 'string') return true;
  try {
    JSON.parse(value);
    return true;
  } catch {
    return false;
  }
}

/** A condition may only compare a column with a value that column could hold. */
export function checkValues(filter: Filter, column: (name: string) => ColumnModel): void {
  if ('not' in filter) checkValues(filter.not, column);
  else if ('and' in filter) for (const part of filter.and) checkValues(part, column);
  else if ('or' in filter) for (const part of filter.or) checkValues(part, column);
  else {
    const model = column(filter.column);
    if (filter.op === 'is_null') return;
    const values = filter.op === 'in' ? filter.value : [filter.value];
    if (values.some((value) => !comparable(model, value))) {
      throw new SchemaError(`${filter.column}: compared with a value of the wrong type`);
    }
  }
}
