import { SchemaError, ValidationError } from '@web-app/model';
import type { RecordId } from '@web-app/database';
import { check, z } from '@web-app/validation';

const MAX_ID = 2 ** 31 - 1;

/** The id of a system record from a path. */
export function idOf(value: string): number {
  if (!/^\d{1,15}$/.test(value)) throw new ValidationError([], 'the id is a number');
  const id = Number(value);
  if (id > MAX_ID) throw new SchemaError('no record with that id', 'not_found');
  return id;
}

/** The id of any record; the core refuses a kind the table does not have. */
export function recordIdOf(value: string): RecordId {
  if (/^\d+$/.test(value)) return idOf(value);
  if (!check(z.uuid(), value).ok) throw new ValidationError([], 'the id is a number or a UUID');
  return value.toLowerCase();
}
