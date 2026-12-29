import { FIELDS } from '@web-app/core';
import type { Knex } from 'knex';
import { widenCheck } from './widen-check.ts';

/** A field may also be a `float`. */
export function addFloat(db: Knex): Promise<void> {
  // Written out: a later type needs its own migration.
  const types = [
    'integer',
    'bigint',
    'decimal',
    'float',
    'string',
    'text',
    'boolean',
    'date',
    'datetime',
    'uuid',
    'json',
  ];
  return widenCheck(db, FIELDS, 'type', types);
}
