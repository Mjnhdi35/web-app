import { FIELD_OPTIONS } from '@web-app/core';
import type { Knex } from 'knex';
import { widenCheck } from './widen-check.ts';

/** Field options may also be `min` and `max`. */
export function addBounds(db: Knex): Promise<void> {
  const keys = ['length', 'precision', 'scale', 'default', 'min', 'max'];
  return widenCheck(db, FIELD_OPTIONS, 'key', keys);
}
