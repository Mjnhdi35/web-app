import { SchemaError, ValidationError } from '@web-app/core';

const MAX_ID = 2 ** 31 - 1;

/** A record id from a path. */
export function idOf(value: string): number {
  if (!/^\d{1,15}$/.test(value)) throw new ValidationError([], 'the id is a number');
  const id = Number(value);
  if (id > MAX_ID) throw new SchemaError('no record with that id', 'not_found');
  return id;
}
